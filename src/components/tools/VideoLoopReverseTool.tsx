import { useState } from 'react';
import { AlertTriangle, Repeat } from 'lucide-react';
import { fetchFile } from '@ffmpeg/util';
import { Checkbox } from '@/components/ui/checkbox';
import { HelpTooltip } from '@/components/ui/tooltip';
import { formatTimeSeconds } from '@/lib/audioUtils';
import { getFFmpeg } from '@/lib/ffmpegClient';
import {
  buildBoomerangFilterComplex,
  getVideoCodecArgs,
  VIDEO_FORMAT_META,
  type VideoOutputFormat,
} from '@/lib/videoUtils';
import SingleVideoWorkspace, { type LoadedVideoMeta } from './SingleVideoWorkspace';

type ClipEffectMode = 'loop' | 'boomerang' | 'reverse';

const CHUNK_SECONDS = 6;

function buildSafeEncodeArgs(outputFormat: VideoOutputFormat, withAudio: boolean): string[] {
  if (outputFormat === 'webm') {
    return [
      '-c:v',
      'libvpx',
      '-b:v',
      '1200k',
      '-deadline',
      'realtime',
      '-cpu-used',
      '4',
      ...(withAudio ? ['-c:a', 'libvorbis', '-ac', '2', '-ar', '44100'] : ['-an']),
    ];
  }
  return [
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-tune',
    'zerolatency',
    '-crf',
    '24',
    '-pix_fmt',
    'yuv420p',
    ...(withAudio ? ['-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-ar', '44100'] : ['-an']),
  ];
}

async function runReverseOrBoomerang({
  mode,
  includeAudio,
  inputFile,
  meta,
  outputFormat,
  setStatus,
  setProgress,
  isCancelled,
}: {
  mode: 'reverse' | 'boomerang';
  includeAudio: boolean;
  inputFile: File;
  meta: LoadedVideoMeta;
  outputFormat: VideoOutputFormat;
  setStatus: (text: string) => void;
  setProgress: (pct: number | null) => void;
  isCancelled: () => boolean;
}): Promise<Blob> {
  const ffmpeg = await getFFmpeg(setStatus);
  const ts = Date.now();
  const inExt = inputFile.name.split('.').pop()?.toLowerCase() || 'mp4';
  const outMeta = VIDEO_FORMAT_META[outputFormat];
  const inputName = `vlr_in_${ts}.${inExt}`;
  const outputName = `vlr_out_${ts}.${outMeta.ext}`;
  const listName = `vlr_list_${ts}.txt`;
  const tempFiles: string[] = [inputName, outputName, listName];

  const duration = Math.max(0.1, meta.duration || 1);
  let audioEnabled = includeAudio;

  try {
    setStatus('Loading clip into browser workspace...');
    setProgress(5);
    await ffmpeg.writeFile(inputName, await fetchFile(inputFile));
    if (isCancelled()) throw new Error('Cancelled');

    const execChecked = async (args: string[], label: string) => {
      const logs: string[] = [];
      const onLog = ({ message }: { message: string }) => {
        if (message?.trim()) {
          logs.push(message.trim());
          if (logs.length > 12) logs.shift();
        }
      };
      ffmpeg.on('log', onLog);
      try {
        const code = await ffmpeg.exec(args);
        if (code !== 0) {
          const detail = logs.filter((l) => !/^frame=|^size=/i.test(l)).slice(-4).join(' | ');
          throw new Error(detail || `${label} failed with exit code ${code}`);
        }
      } finally {
        ffmpeg.off('log', onLog);
      }
    };

    const vfBase = 'scale=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1';

    if (duration <= CHUNK_SECONDS) {
      setStatus(mode === 'boomerang' ? 'Building boomerang clip...' : 'Reversing clip...');
      setProgress(25);
      const args =
        mode === 'boomerang'
          ? [
              '-i',
              inputName,
              '-filter_complex',
              buildBoomerangFilterComplex(audioEnabled),
              '-map',
              '[vout]',
              ...(audioEnabled ? ['-map', '[aout]'] : []),
              ...buildSafeEncodeArgs(outputFormat, audioEnabled),
              ...(outputFormat === 'mp4' ? ['-movflags', '+faststart'] : []),
              outputName,
            ]
          : [
              '-i',
              inputName,
              '-vf',
              `${vfBase},reverse`,
              ...(audioEnabled ? ['-af', 'areverse,aresample=44100'] : []),
              ...buildSafeEncodeArgs(outputFormat, audioEnabled),
              ...(outputFormat === 'mp4' ? ['-movflags', '+faststart'] : []),
              outputName,
            ];

      try {
        await execChecked(args, mode === 'boomerang' ? 'Boomerang encode' : 'Reverse encode');
      } catch (err) {
        if (audioEnabled) {
          setStatus(
            mode === 'boomerang'
              ? 'Retrying boomerang cleanly without audio track...'
              : 'Retrying reverse cleanly without audio track...'
          );
          const fallbackArgs =
            mode === 'boomerang'
              ? [
                  '-i',
                  inputName,
                  '-filter_complex',
                  buildBoomerangFilterComplex(false),
                  '-map',
                  '[vout]',
                  ...buildSafeEncodeArgs(outputFormat, false),
                  ...(outputFormat === 'mp4' ? ['-movflags', '+faststart'] : []),
                  outputName,
                ]
              : [
                  '-i',
                  inputName,
                  '-vf',
                  `${vfBase},reverse`,
                  ...buildSafeEncodeArgs(outputFormat, false),
                  ...(outputFormat === 'mp4' ? ['-movflags', '+faststart'] : []),
                  outputName,
                ];
          await execChecked(fallbackArgs, 'Silent encode');
        } else {
          throw err;
        }
      }
    } else {
      const ranges: { start: number; dur: number }[] = [];
      for (let t = 0; t < duration - 0.04; t += CHUNK_SECONDS) {
        const dur = Math.min(CHUNK_SECONDS, duration - t);
        if (dur > 0.04) ranges.push({ start: Number(t.toFixed(3)), dur: Number(dur.toFixed(3)) });
      }

      const concatEntries: string[] = [];
      const totalSteps = mode === 'boomerang' ? ranges.length * 2 : ranges.length;
      let doneSteps = 0;

      if (mode === 'boomerang') {
        for (let i = 0; i < ranges.length; i++) {
          if (isCancelled()) throw new Error('Cancelled');
          const { start, dur } = ranges[i];
          const segName = `vlr_fwd_${i}_${ts}.${outMeta.ext}`;
          tempFiles.push(segName);
          setStatus(`Encoding forward segment ${i + 1}/${ranges.length}...`);
          const runFwd = async (withAud: boolean) =>
            execChecked(
              [
                '-ss',
                String(start),
                '-t',
                String(dur),
                '-i',
                inputName,
                '-vf',
                `${vfBase},setpts=PTS-STARTPTS`,
                ...(withAud ? ['-af', 'aresample=44100,asetpts=PTS-STARTPTS'] : []),
                ...buildSafeEncodeArgs(outputFormat, withAud),
                segName,
              ],
              `Forward segment ${i + 1}`
            );

          try {
            await runFwd(audioEnabled);
          } catch (err) {
            if (audioEnabled && i === 0) {
              audioEnabled = false;
              await runFwd(false);
            } else {
              throw err;
            }
          }
          concatEntries.push(`file '${segName}'`);
          doneSteps += 1;
          setProgress(10 + Math.round((doneSteps / totalSteps) * 78));
        }
      }

      for (let i = ranges.length - 1; i >= 0; i--) {
        if (isCancelled()) throw new Error('Cancelled');
        const { start, dur } = ranges[i];
        const segName = `vlr_rev_${i}_${ts}.${outMeta.ext}`;
        tempFiles.push(segName);
        setStatus(`Reversing segment ${ranges.length - i}/${ranges.length}...`);

        const runSeg = async (withAud: boolean) =>
          execChecked(
            [
              '-ss',
              String(start),
              '-t',
              String(dur),
              '-i',
              inputName,
              '-vf',
              `${vfBase},reverse,setpts=PTS-STARTPTS`,
              ...(withAud ? ['-af', 'areverse,aresample=44100,asetpts=PTS-STARTPTS'] : []),
              ...buildSafeEncodeArgs(outputFormat, withAud),
              segName,
            ],
            `Reverse segment ${i + 1}`
          );

        try {
          await runSeg(audioEnabled);
        } catch (err) {
          if (audioEnabled) {
            audioEnabled = false;
            await runSeg(false);
          } else {
            throw err;
          }
        }

        concatEntries.push(`file '${segName}'`);
        doneSteps += 1;
        setProgress(10 + Math.round((doneSteps / totalSteps) * 78));
      }

      if (isCancelled()) throw new Error('Cancelled');
      setStatus('Joining reversed segments...');
      setProgress(92);
      await ffmpeg.writeFile(listName, concatEntries.join('\n'));
      await execChecked(
        [
          '-f',
          'concat',
          '-safe',
          '0',
          '-i',
          listName,
          '-c',
          'copy',
          ...(outputFormat === 'mp4' ? ['-movflags', '+faststart'] : []),
          outputName,
        ],
        'Concat segments'
      );
    }

    setProgress(98);
    const outData = await ffmpeg.readFile(outputName);
    if (!(outData instanceof Uint8Array)) throw new Error('Unexpected FFmpeg output format.');
    const copy = new Uint8Array(outData.byteLength);
    copy.set(outData);
    setProgress(100);
    return new Blob([copy.buffer], { type: outMeta.mime });
  } finally {
    for (const f of tempFiles) {
      await ffmpeg.deleteFile(f).catch(() => {});
    }
  }
}

const VideoLoopReverseTool = () => {
  const [mode, setMode] = useState<ClipEffectMode>('loop');
  const [loopCount, setLoopCount] = useState(2);
  const [includeAudio, setIncludeAudio] = useState(true);

  const modifiedCount = (mode !== 'loop' ? 1 : 0) + (loopCount !== 2 ? 1 : 0) + (!includeAudio ? 1 : 0);

  return (
    <SingleVideoWorkspace
      actionLabel={
        mode === 'loop'
          ? `Loop ${loopCount}×`
          : mode === 'boomerang'
            ? 'Create Boomerang'
            : 'Reverse Video'
      }
      actionIcon={<Repeat className="size-4" />}
      outputSuffix={mode === 'loop' ? `loop_${loopCount}x` : mode}
      formats={['mp4', 'webm']}
      settingsKey={`${mode}:${loopCount}:${includeAudio}`}
      customizeModifiedCount={modifiedCount}
      customizeTitle="Customize loop & reverse"
      customizeDescription="Choose output format and audio track handling."
      onResetSettings={() => {
        setMode('loop');
        setLoopCount(2);
        setIncludeAudio(true);
      }}
      buildFFmpegArgs={({ inputName, outputName, outputFormat }) => {
        const videoCodec = getVideoCodecArgs(outputFormat, 24, 'ultrafast');
        const extraLoops = Math.max(1, loopCount - 1);
        if (!includeAudio) {
          return ['-stream_loop', String(extraLoops), '-i', inputName, '-an', ...videoCodec, outputName];
        }
        return ['-stream_loop', String(extraLoops), '-i', inputName, ...videoCodec, outputName];
      }}
      executeCustom={
        mode === 'reverse' || mode === 'boomerang'
          ? (ctx) =>
              runReverseOrBoomerang({
                mode,
                includeAudio,
                ...ctx,
              })
          : undefined
      }
      renderCustomize={({ processing }) => (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <label
              htmlFor="vlr-include-audio"
              className="inline-flex items-center gap-2.5 min-h-[44px] text-xs font-medium text-foreground cursor-pointer"
            >
              <Checkbox
                id="vlr-include-audio"
                checked={includeAudio}
                disabled={processing}
                onCheckedChange={(checked) => setIncludeAudio(Boolean(checked))}
              />
              <span>
                {mode === 'boomerang'
                  ? 'Include forward + reversed audio'
                  : mode === 'reverse'
                    ? 'Reverse audio track too'
                    : 'Keep audio track'}
              </span>
            </label>
            <HelpTooltip
              label="About audio track handling"
              text="Uncheck for a silent loop or bounce, or if reversing audio causes extra memory usage on long clips."
            />
          </div>
          {mode === 'boomerang' && (
            <p role="status" className="inline-flex items-start gap-1.5 text-xs font-medium text-warning-ink">
              <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
              <span>
                {includeAudio
                  ? 'Boomerang encodes forward and reversed audio, falling back to silent video if no audio track exists.'
                  : 'Audio will be removed so the Boomerang clip exports silently.'}
              </span>
            </p>
          )}
        </div>
      )}
      renderControls={({ meta, processing }) => {
        const expectedDur =
          mode === 'loop'
            ? meta.duration * loopCount
            : mode === 'boomerang'
              ? meta.duration * 2
              : meta.duration;
        const needsFrameBuffer = mode === 'reverse' || mode === 'boomerang';

        return (
          <div className="space-y-4">
            <div className="space-y-2">
              <span className="text-xs font-semibold text-foreground block">Effect mode</span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {([
                  { id: 'loop', label: 'Loop Repeat', hint: 'Play clip 2×–6× in a row' },
                  { id: 'boomerang', label: 'Boomerang', hint: 'Forward + Reverse bounce' },
                  { id: 'reverse', label: 'Reverse Playback', hint: 'Play backwards end-to-start' },
                ] as const).map((opt) => {
                  const active = mode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={processing}
                      aria-pressed={active}
                      onClick={() => setMode(opt.id)}
                      className={`min-h-[44px] text-left px-3 py-2 rounded-md border transition-colors cursor-pointer ${
                        active
                          ? 'border-primary bg-primary-soft text-primary-ink'
                          : 'border-border-control bg-card text-foreground hover:border-foreground/30'
                      }`}
                    >
                      <span className="block text-xs font-semibold">{opt.label}</span>
                      <span className="block text-[11px] text-muted-foreground mt-0.5">{opt.hint}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {mode === 'loop' && (
              <div className="space-y-2">
                <div className="flex justify-between font-mono text-xs tabular-nums">
                  <span className="font-semibold font-sans text-foreground">Repeat count</span>
                  <span className="font-semibold text-foreground">{loopCount}× ({formatTimeSeconds(expectedDur)})</span>
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  {[2, 3, 4, 5, 6].map((n) => {
                    const active = loopCount === n;
                    return (
                      <button
                        key={n}
                        type="button"
                        disabled={processing}
                        aria-pressed={active}
                        onClick={() => setLoopCount(n)}
                        className={`min-h-[40px] text-xs font-mono font-medium rounded-md border transition-colors cursor-pointer tabular-nums ${
                          active
                            ? 'border-primary bg-primary-soft text-primary-ink'
                            : 'border-border-control bg-card text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {n}×
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {needsFrameBuffer && meta.duration > 6 && (
              <p className="text-xs text-muted-foreground">
                Clips over 6s are reversed automatically in memory-safe 6s segments so browser RAM stays low.
              </p>
            )}
          </div>
        );
      }}
      renderSummary={({ meta, outputFormat }) => {
        const expectedDur =
          mode === 'loop'
            ? meta.duration * loopCount
            : mode === 'boomerang'
              ? meta.duration * 2
              : meta.duration;
        return (
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-x-6 gap-y-1.5 font-mono text-xs text-muted-foreground tabular-nums">
            <span>
              Mode: <strong className="text-foreground">{mode === 'loop' ? `Loop ${loopCount}×` : mode}</strong>
            </span>
            <span>
              Out duration: <strong className="text-foreground">{formatTimeSeconds(expectedDur)}</strong>
            </span>
            <span>
              Resolution: <strong className="text-foreground">{meta.width ? `${meta.width}×${meta.height}` : 'Source'}</strong>
            </span>
            <span>
              Format: <strong className="text-foreground">{outputFormat.toUpperCase()}</strong>
            </span>
          </div>
        );
      }}
    />
  );
};

export default VideoLoopReverseTool;
