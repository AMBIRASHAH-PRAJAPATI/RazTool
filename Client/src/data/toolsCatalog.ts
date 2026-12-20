export type YouTubeMode =
  | 'all'
  | 'to-mp3'
  | 'video-audio'
  | 'to-mp4'
  | 'shorts'
  | 'video-only';

export interface YouTubeCardItem {
  id: YouTubeMode;
  title: string;
  description: string;
  badge: string;
  placeholder: string;
  defaultTab: 'video' | 'audio';
  formatFilter: 'all' | 'combined' | 'videoOnly' | 'mp3';
}

export const YOUTUBE_TOOL_CARDS: YouTubeCardItem[] = [
  {
    id: 'to-mp3',
    title: 'YouTube to MP3',
    description: 'Transcode public audio tracks to 192kbps MP3 with default language selection.',
    badge: 'Audio · MP3',
    placeholder: 'https://www.youtube.com/watch?v=...',
    defaultTab: 'audio',
    formatFilter: 'mp3',
  },
  {
    id: 'video-audio',
    title: 'YouTube Video & Audio',
    description: 'Muxed H.264 video with default-language AAC audio for QuickTime and mobile.',
    badge: 'Combined · HD',
    placeholder: 'https://www.youtube.com/watch?v=...',
    defaultTab: 'video',
    formatFilter: 'combined',
  },
  {
    id: 'to-mp4',
    title: 'YouTube to MP4',
    description: 'Standard faststart MP4 containers from 144p up to 1080p60.',
    badge: 'MP4 · Faststart',
    placeholder: 'https://www.youtube.com/watch?v=...',
    defaultTab: 'video',
    formatFilter: 'combined',
  },
  {
    id: 'shorts',
    title: 'Shorts Download',
    description: 'Save vertical 9:16 YouTube Shorts with paired H.264 video and AAC audio.',
    badge: 'Shorts · 9:16',
    placeholder: 'https://www.youtube.com/shorts/...',
    defaultTab: 'video',
    formatFilter: 'combined',
  },
  {
    id: 'all',
    title: 'YouTube Video Downloader',
    description: 'Inspect all available combined MP4, video-only, audio-only, and MP3 streams.',
    badge: 'All Formats',
    placeholder: 'Paste any YouTube or Shorts link...',
    defaultTab: 'video',
    formatFilter: 'all',
  },
  {
    id: 'video-only',
    title: 'Video Only',
    description: 'Download raw video-only MP4 or WebM streams without an audio track.',
    badge: 'No Audio · Raw',
    placeholder: 'https://www.youtube.com/watch?v=...',
    defaultTab: 'video',
    formatFilter: 'videoOnly',
  },
];

export type MediaToolStatus = 'available' | 'coming-soon';
export type ToolCategory = 'audio' | 'video' | 'image-pdf' | 'utilities';

export interface MediaToolItem {
  id: string;
  slug: string;
  name: string;
  category: ToolCategory;
  description: string;
  engine: string;
  processingMode: 'browser' | 'server';
  status: MediaToolStatus;
  phase: number;
  phaseLabel: string;
  inputs: string[];
  outputs: string[];
  limitations: string[];
  steps: string[];
  faqs: { question: string; answer: string }[];
  featured?: boolean;
}

export const MEDIA_TOOLS: MediaToolItem[] = [
  // Phase 1 — Live Browser Tools
  {
    id: 'mp3-cutter',
    slug: 'mp3-cutter',
    name: 'MP3 Cutter / Trimmer',
    category: 'audio',
    description: 'Visualize waveform peaks, trim exact start/end timestamps, apply fade-in/out, and export MP3 or WAV.',
    engine: 'Web Audio API + FFmpeg.wasm',
    processingMode: 'browser',
    status: 'available',
    phase: 1,
    phaseLabel: 'Available',
    inputs: ['MP3', 'WAV', 'AAC', 'M4A', 'OGG'],
    outputs: ['MP3', 'WAV'],
    limitations: [
      'Max recommended file size: 250 MB (browser memory constraint).',
      'MP3 export loads the single-thread FFmpeg.wasm core (~31 MB) on first export.',
    ],
    steps: [
      'Select or drop an audio file into the workspace.',
      'Drag the Start/End waveform handles or enter exact times in seconds.',
      'Click Preview to verify your cut and optional fade-in/out.',
      'Choose MP3 or WAV and export directly to your device.',
    ],
    faqs: [
      {
        question: 'Is my audio file uploaded to a server?',
        answer: 'No. Waveform decoding, previewing, and trimming happen locally inside your browser.',
      },
      {
        question: 'Which export format should I pick?',
        answer: 'Pick MP3 (192kbps) for small shareable files or WAV for lossless uncompressed audio.',
      },
    ],
    featured: true,
  },
  {
    id: 'audio-extractor',
    slug: 'audio-extractor',
    name: 'Audio Extractor from Video',
    category: 'audio',
    description: 'Pull the audio track out of a local MP4, WebM, or MOV video into MP3, WAV, M4A, OGG, or FLAC.',
    engine: 'FFmpeg.wasm',
    processingMode: 'browser',
    status: 'available',
    phase: 1,
    phaseLabel: 'Available',
    inputs: ['MP4', 'WebM', 'MOV', 'MKV'],
    outputs: ['MP3', 'WAV', 'M4A', 'OGG', 'FLAC'],
    limitations: [
      'Max recommended file size: 250 MB.',
      'Videos that contain no audio stream will report an extraction error.',
    ],
    steps: [
      'Select or drop your local video file.',
      'Choose your output audio format (MP3, WAV, M4A, OGG, or FLAC).',
      'Click Extract Audio and watch real-time FFmpeg progress.',
      'Preview the extracted audio and download it.',
    ],
    faqs: [
      {
        question: 'Does this re-encode my video?',
        answer: 'No. FFmpeg.wasm ignores the video track (-vn) and extracts only the audio stream.',
      },
      {
        question: 'Are extracted files saved anywhere?',
        answer: 'No. Everything stays in browser memory and object URLs are revoked when you reset or close the tab.',
      },
    ],
    featured: true,
  },
  {
    id: 'mute-video',
    slug: 'mute-video',
    name: 'Mute Video',
    category: 'video',
    description: 'Strip all audio tracks from a video clip cleanly without re-encoding video frames.',
    engine: 'FFmpeg.wasm',
    processingMode: 'browser',
    status: 'available',
    phase: 1,
    phaseLabel: 'Available',
    inputs: ['MP4', 'WebM', 'MOV', 'MKV'],
    outputs: ['MP4', 'WebM'],
    limitations: [
      'Max recommended file size: 250 MB.',
      'Uses zero-loss stream copy (-c:v copy -an) so output matches your original video codec.',
    ],
    steps: [
      'Drop or choose the video file you want to silence.',
      'Verify file size and preview your source clip.',
      'Click Mute Video to strip the audio track with stream copy.',
      'Preview the muted result and download immediately.',
    ],
    faqs: [
      {
        question: 'Does muting reduce video quality?',
        answer: 'No. Using FFmpeg stream copy (-c:v copy -an) copies video frames directly with zero quality loss.',
      },
    ],
    featured: true,
  },

  // Audio Tools — Phase 2 Live
  {
    id: 'audio-converter',
    slug: 'audio-converter',
    name: 'Audio Converter',
    category: 'audio',
    description: 'Convert between MP3, WAV, M4A (AAC), OGG, and FLAC with selectable bitrate presets.',
    engine: 'FFmpeg.wasm',
    processingMode: 'browser',
    status: 'available',
    phase: 2,
    phaseLabel: 'Available',
    inputs: ['MP3', 'WAV', 'AAC', 'M4A', 'OGG', 'FLAC'],
    outputs: ['MP3', 'WAV', 'M4A', 'OGG', 'FLAC'],
    limitations: ['Max recommended file size: 250 MB in browser memory.'],
    steps: [
      'Drop or choose an input audio file.',
      'Select target format (MP3, WAV, M4A/AAC, OGG, or FLAC) and bitrate.',
      'Click Convert and watch real-time FFmpeg.wasm progress.',
      'Preview and download the converted file.',
    ],
    faqs: [{ question: 'Are files uploaded during conversion?', answer: 'No. Conversion runs inside your browser via FFmpeg.wasm.' }],
  },
  {
    id: 'audio-merger',
    slug: 'audio-merger',
    name: 'Audio Merger',
    category: 'audio',
    description: 'Join 2 or more audio tracks sequentially with automatic sample rate normalization.',
    engine: 'FFmpeg.wasm',
    processingMode: 'browser',
    status: 'available',
    phase: 2,
    phaseLabel: 'Available',
    inputs: ['MP3', 'WAV', 'AAC', 'M4A', 'OGG', 'FLAC'],
    outputs: ['MP3', 'WAV', 'M4A', 'OGG', 'FLAC'],
    limitations: ['Combined size of all tracks should stay under 250 MB.'],
    steps: [
      'Add 2 or more audio files.',
      'Reorder tracks with the Up/Down controls.',
      'Pick output format and click Merge Tracks.',
      'Preview and download the merged audio file.',
    ],
    faqs: [{ question: 'Can I merge tracks with different sample rates?', answer: 'Yes. FFmpeg normalizes every track to 44.1 kHz stereo before concatenating.' }],
  },
  {
    id: 'audio-speed',
    slug: 'audio-speed',
    name: 'Audio Speed Changer',
    category: 'audio',
    description: 'Adjust playback tempo (0.5x to 2.0x) while preserving natural pitch.',
    engine: 'FFmpeg.wasm (atempo)',
    processingMode: 'browser',
    status: 'available',
    phase: 2,
    phaseLabel: 'Available',
    inputs: ['MP3', 'WAV', 'AAC', 'M4A', 'OGG', 'FLAC'],
    outputs: ['MP3', 'WAV', 'M4A', 'OGG', 'FLAC'],
    limitations: ['Supports 0.50x to 2.00x tempo range; max 250 MB file size.'],
    steps: [
      'Drop or select an audio file.',
      'Choose a speed preset or drag the tempo slider (0.50x–2.00x).',
      'Pick output format and apply speed change.',
      'Preview and download.',
    ],
    faqs: [{ question: 'Does changing speed shift pitch?', answer: 'No. FFmpeg atempo adjusts tempo while preserving pitch.' }],
  },
  {
    id: 'audio-volume',
    slug: 'audio-volume',
    name: 'Audio Volume Changer',
    category: 'audio',
    description: 'Boost quiet recordings or attenuate loud audio tracks cleanly (-15 dB to +15 dB).',
    engine: 'FFmpeg.wasm (volume)',
    processingMode: 'browser',
    status: 'available',
    phase: 2,
    phaseLabel: 'Available',
    inputs: ['MP3', 'WAV', 'AAC', 'M4A', 'OGG', 'FLAC'],
    outputs: ['MP3', 'WAV', 'M4A', 'OGG', 'FLAC'],
    limitations: ['Extreme positive gain (+10 dB or higher) on already-loud audio may clip; max 250 MB.'],
    steps: [
      'Drop or choose an audio file.',
      'Set gain adjustment in decibels (-15 dB to +15 dB).',
      'Select output format and export.',
      'Preview the adjusted audio and download.',
    ],
    faqs: [{ question: 'How much gain should I add to quiet speech?', answer: '+3 dB to +6 dB is usually enough without risking distortion.' }],
  },
  {
    id: 'audio-fade',
    slug: 'audio-fade',
    name: 'Audio Fade In / Fade Out',
    category: 'audio',
    description: 'Apply smooth quarter-sine, linear, or exponential fade ramps to track edges.',
    engine: 'FFmpeg.wasm (afade)',
    processingMode: 'browser',
    status: 'available',
    phase: 2,
    phaseLabel: 'Available',
    inputs: ['MP3', 'WAV', 'AAC', 'M4A', 'OGG', 'FLAC'],
    outputs: ['MP3', 'WAV', 'M4A', 'OGG', 'FLAC'],
    limitations: ['Fade durations are capped at half the track length; max 250 MB.'],
    steps: [
      'Load an audio file.',
      'Set Fade In and Fade Out durations and curve shape.',
      'Pick output format and export.',
      'Preview and download.',
    ],
    faqs: [{ question: 'Which fade curve sounds most natural?', answer: 'Smooth (Quarter Sine) works well for music and intros.' }],
  },
  {
    id: 'silence-sections',
    slug: 'silence-sections',
    name: 'Silence Sections',
    category: 'audio',
    description: 'Mute selected timestamp ranges to zero volume or remove them cleanly from the track.',
    engine: 'Web Audio API + FFmpeg.wasm',
    processingMode: 'browser',
    status: 'available',
    phase: 2,
    phaseLabel: 'Available',
    inputs: ['MP3', 'WAV', 'AAC', 'M4A', 'OGG', 'FLAC'],
    outputs: ['MP3', 'WAV', 'M4A', 'OGG', 'FLAC'],
    limitations: ['Max 250 MB; Mute keeps total duration while Remove shortens the track.'],
    steps: [
      'Load your audio file to inspect its waveform.',
      'Select the Start and End timestamps for the target range.',
      'Choose Mute section or Remove section.',
      'Export and download your updated audio.',
    ],
    faqs: [{ question: 'What is the difference between Mute and Remove?', answer: 'Mute zeroes volume during the range (keeping sync); Remove cuts that segment out completely.' }],
  },

  // Video Tools — Phase 3 Live
  {
    id: 'video-cutter',
    slug: 'video-cutter',
    name: 'Video Cutter / Trimmer',
    category: 'video',
    description: 'Trim start and end timestamps on MP4 and WebM clips with playhead sync and timeline selection.',
    engine: 'FFmpeg.wasm',
    processingMode: 'browser',
    status: 'available',
    phase: 3,
    phaseLabel: 'Available',
    inputs: ['MP4', 'WebM', 'MOV', 'MKV'],
    outputs: ['MP4', 'WebM'],
    limitations: [
      'Max recommended file size: 250 MB in browser memory.',
      'Frame-accurate mode re-encodes via H.264/VP8; fast keyframe copy only cuts on keyframes.',
    ],
    steps: [
      'Drop or choose a local video file.',
      'Drag Start and End sliders or snap them to the current video playhead.',
      'Choose Frame-accurate or Fast keyframe copy and output format.',
      'Trim & Export directly to your device.',
    ],
    faqs: [{ question: 'Is cutting frame-accurate?', answer: 'Yes in Frame-accurate mode; Fast keyframe copy is instant but aligns to nearest keyframes.' }],
    featured: true,
  },
  {
    id: 'video-converter',
    slug: 'video-converter',
    name: 'Video Format Converter',
    category: 'video',
    description: 'Convert between MP4 (H.264), WebM (VP8), and MOV containers with quality presets.',
    engine: 'FFmpeg.wasm',
    processingMode: 'browser',
    status: 'available',
    phase: 3,
    phaseLabel: 'Available',
    inputs: ['MP4', 'WebM', 'MOV', 'MKV'],
    outputs: ['MP4', 'WebM', 'MOV'],
    limitations: [
      'Max recommended file size: 250 MB.',
      'Re-encoding full video in single-thread FFmpeg.wasm can be CPU-intensive on long clips.',
    ],
    steps: [
      'Drop or choose an input video.',
      'Pick a quality preset (Compact, Balanced, High) and target format (MP4, WebM, MOV).',
      'Click Convert Video and monitor progress.',
      'Preview and download the converted clip.',
    ],
    faqs: [{ question: 'Which format is most compatible?', answer: 'MP4 (H.264 + AAC + yuv420p) works across macOS QuickTime, iOS, Android, and all browsers.' }],
  },
  {
    id: 'video-resizer',
    slug: 'video-resizer',
    name: 'Video Resizer',
    category: 'video',
    description: 'Scale video dimensions to 1080p, 720p, 480p, 9:16, 1:1, or custom locked aspect ratios.',
    engine: 'FFmpeg.wasm',
    processingMode: 'browser',
    status: 'available',
    phase: 3,
    phaseLabel: 'Available',
    inputs: ['MP4', 'WebM', 'MOV', 'MKV'],
    outputs: ['MP4', 'WebM'],
    limitations: [
      'Dimensions are automatically rounded to even integers for H.264 yuv420p compatibility.',
      'Max recommended file size: 250 MB.',
    ],
    steps: [
      'Load a local video file to inspect its original resolution.',
      'Choose a preset or enter custom width/height with optional aspect-ratio lock.',
      'Pick MP4 or WebM output and click Resize.',
      'Preview and download.',
    ],
    faqs: [{ question: 'Can I preserve aspect ratio?', answer: 'Yes, Aspect locked mode automatically updates height/width proportionally.' }],
  },
  {
    id: 'video-cropper',
    slug: 'video-cropper',
    name: 'Video Cropper',
    category: 'video',
    description: 'Crop horizontal clips into 9:16 Reels, 1:1 Square, 4:5 Portrait, or custom frames with live overlay.',
    engine: 'FFmpeg.wasm',
    processingMode: 'browser',
    status: 'available',
    phase: 3,
    phaseLabel: 'Available',
    inputs: ['MP4', 'WebM', 'MOV', 'MKV'],
    outputs: ['MP4', 'WebM'],
    limitations: [
      'Crop box coordinates and dimensions snap to even pixels for codec compatibility.',
      'Max recommended file size: 250 MB.',
    ],
    steps: [
      'Load a video to view the live crop overlay on the video frame.',
      'Pick an aspect ratio preset (Free, 16:9, 9:16, 1:1, 4:5) or adjust Width/Height/X/Y.',
      'Click Crop and monitor progress.',
      'Preview the cropped clip and download.',
    ],
    faqs: [{ question: 'Does the preview match the exported video?', answer: 'Yes, the overlay percentages map 1:1 to FFmpeg crop=W:H:X:Y pixel coordinates.' }],
  },
  // Video Tools — Phase 4 Live
  {
    id: 'video-compressor',
    slug: 'video-compressor',
    name: 'Video Compressor',
    category: 'video',
    description: 'Reduce video file size using source-aware bitrate presets or Web 480p downscaling in-browser.',
    engine: 'FFmpeg.wasm',
    processingMode: 'browser',
    status: 'available',
    phase: 4,
    phaseLabel: 'Available',
    inputs: ['MP4', 'WebM', 'MOV', 'MKV'],
    outputs: ['MP4', 'WebM'],
    limitations: [
      'Max recommended file size: 250 MB in browser memory.',
      'Re-encoding in single-thread FFmpeg.wasm can be slow on long or 4K videos.',
    ],
    steps: [
      'Drop or choose a local video file.',
      'Select a compression preset (Light, Balanced, Strong, or Web 480p).',
      'Click Compress Video and monitor real-time progress.',
      'Compare output size and download.',
    ],
    faqs: [{ question: 'How much smaller will my video be?', answer: 'Balanced targets roughly 48% of the source bitrate to shrink files significantly with minimal visual loss.' }],
  },
  {
    id: 'video-merger',
    slug: 'video-merger',
    name: 'Video Merger',
    category: 'video',
    description: 'Combine 2 or more video clips sequentially with automatic resolution padding and audio normalization.',
    engine: 'FFmpeg.wasm',
    processingMode: 'browser',
    status: 'available',
    phase: 4,
    phaseLabel: 'Available',
    inputs: ['MP4', 'WebM', 'MOV', 'MKV'],
    outputs: ['MP4'],
    limitations: [
      'Combined size of all clips should stay under 250 MB.',
      'If any clip lacks an audio track, choose "Video only (mute)" mode.',
    ],
    steps: [
      'Add 2 or more video clips.',
      'Reorder clips with Up/Down controls.',
      'Select target resolution and audio handling mode.',
      'Click Merge Clips and download the combined MP4.',
    ],
    faqs: [{ question: 'Can I merge clips with different aspect ratios?', answer: 'Yes. FFmpeg scales and pads each clip cleanly to match the chosen output resolution.' }],
  },
  {
    id: 'video-to-gif',
    slug: 'video-to-gif',
    name: 'Video to GIF',
    category: 'video',
    description: 'Generate palette-optimized animated GIFs with trim, FPS, and width controls.',
    engine: 'FFmpeg.wasm (palettegen/paletteuse)',
    processingMode: 'browser',
    status: 'available',
    phase: 4,
    phaseLabel: 'Available',
    inputs: ['MP4', 'WebM', 'MOV', 'MKV'],
    outputs: ['GIF'],
    limitations: [
      'Clip length is capped at 15 seconds and width at 640px to keep GIF file sizes reasonable.',
      'Max recommended input size: 250 MB.',
    ],
    steps: [
      'Load a video clip.',
      'Set Start offset, Max Length (up to 15s), FPS, and Width.',
      'Click Convert to GIF.',
      'Preview the animated GIF and download.',
    ],
    faqs: [{ question: 'Why limit FPS to 8–15?', answer: '10–12 FPS keeps animated GIF file sizes dramatically smaller while staying smooth.' }],
  },
  {
    id: 'gif-to-mp4',
    slug: 'gif-to-mp4',
    name: 'GIF to MP4',
    category: 'video',
    description: 'Convert heavy animated GIFs into lightweight, faststart H.264 MP4 clips.',
    engine: 'FFmpeg.wasm',
    processingMode: 'browser',
    status: 'available',
    phase: 4,
    phaseLabel: 'Available',
    inputs: ['GIF'],
    outputs: ['MP4'],
    limitations: [
      'Max recommended GIF size: 250 MB.',
      'Odd GIF dimensions are automatically rounded to even pixels for H.264 yuv420p.',
    ],
    steps: [
      'Drop or choose an animated GIF.',
      'Click Convert to MP4.',
      'Preview the looping MP4 and download.',
    ],
    faqs: [{ question: 'How much smaller is MP4?', answer: 'Typically 70–90% smaller than equivalent animated GIFs.' }],
  },

  // Image & Utility Tools
  {
    id: 'video-thumbnail',
    slug: 'video-thumbnail',
    name: 'Video Thumbnail / Frame Extractor',
    category: 'image-pdf',
    description: 'Seek any frame on a local video and export full-resolution PNG or JPG stills.',
    engine: 'HTML5 Video + Canvas',
    processingMode: 'browser',
    status: 'available',
    phase: 5,
    phaseLabel: 'Available',
    inputs: ['MP4', 'WebM', 'MOV', 'MKV'],
    outputs: ['PNG', 'JPG'],
    limitations: [
      'Browser must support decoding the source video codec (H.264/VP8/VP9/AV1).',
      'JPG quality is configurable (50%–100%); PNG exports lossless.',
    ],
    steps: [
      'Load a local video file.',
      'Seek or scrub to the exact frame you want.',
      'Choose PNG or JPG and click Capture Frame.',
      'Preview the still and download.',
    ],
    faqs: [{ question: 'Does it preserve full resolution?', answer: 'Yes, it captures at the video natural videoWidth x videoHeight.' }],
  },
  {
    id: 'image-to-pdf',
    slug: 'image-to-pdf',
    name: 'Image to PDF',
    category: 'image-pdf',
    description: 'Arrange PNG, JPG, and WebP images into a clean, multi-page PDF locally.',
    engine: 'Canvas + Local PDF Builder',
    processingMode: 'browser',
    status: 'available',
    phase: 5,
    phaseLabel: 'Available',
    inputs: ['PNG', 'JPG', 'WebP'],
    outputs: ['PDF'],
    limitations: [
      'Images are rendered via Canvas and embedded as high-quality JPEG streams inside the PDF.',
      'Transparent PNGs are flattened onto a white page background.',
    ],
    steps: [
      'Select one or more PNG, JPG, or WebP images.',
      'Reorder pages using the Up/Down controls.',
      'Choose A4, Letter, or Fit to Image page sizing.',
      'Click Generate PDF and download.',
    ],
    faqs: [{ question: 'Are my photos uploaded?', answer: 'No, PDF generation happens 100% locally in your browser.' }],
  },
  {
    id: 'video-metadata',
    slug: 'video-metadata',
    name: 'Video Metadata Viewer',
    category: 'utilities',
    description: 'Inspect resolution, duration, container, and codec metadata for local video files.',
    engine: 'HTML5 Video + FFmpeg.wasm',
    processingMode: 'browser',
    status: 'available',
    phase: 5,
    phaseLabel: 'Available',
    inputs: ['MP4', 'WebM', 'MOV', 'MKV'],
    outputs: ['JSON', 'Inspect'],
    limitations: [
      'Max file size limit: 250 MB in browser memory.',
      'Stream parsing reads FFmpeg container headers locally without uploading.',
    ],
    steps: [
      'Drop or choose a local video file.',
      'Inspect container format, video/audio codecs, resolution, FPS, and bitrates.',
      'Click Copy JSON to copy the structured report.',
    ],
    faqs: [{ question: 'Can I copy the metadata as JSON?', answer: 'Yes, click Copy JSON to copy the full inspected report to your clipboard.' }],
  },
  {
    id: 'audio-metadata',
    slug: 'audio-metadata',
    name: 'Audio Metadata Viewer / Editor',
    category: 'utilities',
    description: 'Read and update writable ID3/container tags (title, artist, album) on supported audio files.',
    engine: 'FFmpeg.wasm',
    processingMode: 'browser',
    status: 'available',
    phase: 5,
    phaseLabel: 'Available',
    inputs: ['MP3', 'WAV', 'AAC', 'M4A', 'OGG', 'FLAC'],
    outputs: ['MP3', 'M4A', 'OGG', 'FLAC', 'WAV'],
    limitations: [
      'Streams are copied losslessly (-c copy) without re-encoding audio.',
      'WAV RIFF INFO chunks support fewer tag fields than ID3v2 (MP3) or Vorbis/MP4 tags.',
    ],
    steps: [
      'Upload an audio file to read existing tags.',
      'Edit Title, Artist, Album, Year, Track, Genre, or Comment.',
      'Click Save Metadata & Export to remux without re-encoding.',
      'Download the updated audio file.',
    ],
    faqs: [{ question: 'Does editing tags re-encode my audio?', answer: 'No, FFmpeg remuxes with -c copy so audio quality stays untouched.' }],
  },

  // Phase 6A — Image Studio (Canvas-Native)
  {
    id: 'image-compressor',
    slug: 'image-compressor',
    name: 'Compress Image',
    category: 'image-pdf',
    description: 'Reduce JPG, PNG, and WebP file size with quality and max-width controls locally.',
    engine: 'HTML5 Canvas',
    processingMode: 'browser',
    status: 'available',
    phase: 6,
    phaseLabel: 'Available',
    inputs: ['JPG', 'PNG', 'WebP', 'GIF', 'BMP'],
    outputs: ['WEBP', 'JPG', 'PNG'],
    limitations: [
      'Max recommended image size: 50 MB.',
      'PNG output is lossless; choose WebP or JPG (or lower Max Width) for maximum size reduction.',
    ],
    steps: [
      'Drop or choose an image file.',
      'Adjust quality slider, optional max width, and output format.',
      'Click Compress Image to compare original vs. compressed size.',
      'Download the compressed image.',
    ],
    faqs: [{ question: 'Are my photos uploaded?', answer: 'No, compression happens inside your browser via HTML5 Canvas.' }],
  },
  {
    id: 'image-resizer',
    slug: 'image-resizer',
    name: 'Resize Image',
    category: 'image-pdf',
    description: 'Resize PNG, JPG, WebP, or SVG images by exact pixels or percentage with aspect lock.',
    engine: 'HTML5 Canvas',
    processingMode: 'browser',
    status: 'available',
    phase: 6,
    phaseLabel: 'Available',
    inputs: ['PNG', 'JPG', 'WebP', 'SVG', 'GIF', 'BMP'],
    outputs: ['PNG', 'JPG', 'WEBP'],
    limitations: ['Maximum supported output dimension: 8192 px.'],
    steps: [
      'Load an image.',
      'Choose By Pixels (with Aspect Lock) or By Percentage.',
      'Select PNG, JPG, or WebP and click Resize Image.',
    ],
    faqs: [{ question: 'Can I keep the aspect ratio locked?', answer: 'Yes, Aspect Lock is enabled by default and can be toggled anytime.' }],
  },
  {
    id: 'image-cropper',
    slug: 'image-cropper',
    name: 'Crop Image',
    category: 'image-pdf',
    description: 'Crop images using exact pixel bounds or 1:1, 16:9, 9:16, and 4:5 aspect presets.',
    engine: 'HTML5 Canvas',
    processingMode: 'browser',
    status: 'available',
    phase: 6,
    phaseLabel: 'Available',
    inputs: ['PNG', 'JPG', 'WebP', 'SVG', 'GIF', 'BMP'],
    outputs: ['PNG', 'JPG', 'WEBP'],
    limitations: ['Preview overlay updates in real time before Canvas export.'],
    steps: [
      'Upload an image.',
      'Pick an aspect preset or enter X, Y, Width, Height bounds.',
      'Click Crop Image and download.',
    ],
    faqs: [{ question: 'Which aspect ratios are included?', answer: 'Free, 1:1, 16:9, 9:16, and 4:5 presets are built in.' }],
  },
  {
    id: 'image-converter',
    slug: 'image-converter',
    name: 'Image Format Converter',
    category: 'image-pdf',
    description: 'Convert between PNG, JPG, WebP, SVG, GIF, and BMP formats locally in-browser.',
    engine: 'HTML5 Canvas',
    processingMode: 'browser',
    status: 'available',
    phase: 6,
    phaseLabel: 'Available',
    inputs: ['PNG', 'JPG', 'WebP', 'SVG', 'GIF', 'BMP'],
    outputs: ['JPG', 'PNG', 'WEBP'],
    limitations: [
      'Animated GIFs convert to a static first-frame PNG/JPG/WebP.',
      'Transparent backgrounds flatten to white when converting to JPG.',
    ],
    steps: [
      'Drop any supported image.',
      'Select JPG, PNG, or WebP target format and quality.',
      'Click Convert and download.',
    ],
    faqs: [{ question: 'Can it rasterize SVG to PNG or JPG?', answer: 'Yes, SVG files are rendered via browser SVG support to PNG, JPG, or WebP.' }],
  },
  {
    id: 'image-watermark',
    slug: 'image-watermark',
    name: 'Watermark Image',
    category: 'image-pdf',
    description: 'Stamp custom text or a PNG logo watermark onto images with opacity and position controls.',
    engine: 'HTML5 Canvas',
    processingMode: 'browser',
    status: 'available',
    phase: 6,
    phaseLabel: 'Available',
    inputs: ['PNG', 'JPG', 'WebP', 'GIF', 'BMP'],
    outputs: ['PNG', 'JPG', 'WEBP'],
    limitations: ['Logo watermark stamps scale proportionally to the base image width.'],
    steps: [
      'Load your base image.',
      'Choose Text Watermark or Logo Image.',
      'Set position, opacity, and export.',
    ],
    faqs: [{ question: 'Can I use a transparent PNG logo?', answer: 'Yes, transparent PNGs composite cleanly using the opacity slider.' }],
  },
  {
    id: 'image-filters',
    slug: 'image-filters',
    name: 'Image Filters & Effects',
    category: 'image-pdf',
    description: 'Apply Black & White, Blur, Pixelate, Brightness, Contrast, and Saturation locally.',
    engine: 'HTML5 Canvas',
    processingMode: 'browser',
    status: 'available',
    phase: 6,
    phaseLabel: 'Available',
    inputs: ['PNG', 'JPG', 'WebP', 'GIF', 'BMP'],
    outputs: ['PNG', 'JPG', 'WEBP'],
    limitations: ['Preview and export both render pixelation and filter effects locally via HTML5 Canvas.'],
    steps: [
      'Drop an image.',
      'Toggle quick presets (B&W, Pixelate, Blur) or tune sliders.',
      'Click Apply & Export.',
    ],
    faqs: [{ question: 'Does Pixelate work for censoring faces or text?', answer: 'Yes, increase the Pixelate block size slider to obscure details.' }],
  },
  {
    id: 'image-transform',
    slug: 'image-transform',
    name: 'Rotate, Flip, Round & Border',
    category: 'image-pdf',
    description: 'Rotate 90°, flip H/V, create round profile avatars, and add custom colored borders.',
    engine: 'HTML5 Canvas',
    processingMode: 'browser',
    status: 'available',
    phase: 6,
    phaseLabel: 'Available',
    inputs: ['PNG', 'JPG', 'WebP', 'GIF', 'BMP'],
    outputs: ['PNG', 'JPG', 'WEBP'],
    limitations: ['Round corners and circular profile avatars automatically export as PNG to preserve transparency.'],
    steps: [
      'Load an image.',
      'Rotate, flip, toggle Round Profile Avatar, or add border padding.',
      'Click Apply & Export.',
    ],
    faqs: [{ question: 'How do I make a round profile photo?', answer: 'Click Round Profile Avatar and export — transparent corners are preserved in PNG.' }],
  },
  {
    id: 'image-combine-split',
    slug: 'image-combine-split',
    name: 'Combine & Split Images',
    category: 'image-pdf',
    description: 'Stitch multiple images horizontally/vertically or split one image into grid tiles.',
    engine: 'HTML5 Canvas',
    processingMode: 'browser',
    status: 'available',
    phase: 6,
    phaseLabel: 'Available',
    inputs: ['PNG', 'JPG', 'WebP', 'GIF'],
    outputs: ['JPG', 'PNG', 'WEBP', 'ZIP'],
    limitations: [
      'Combine exports JPG, PNG, or WebP; Split exports individual tile PNGs plus a one-click ZIP archive.',
    ],
    steps: [
      'Switch between Combine Images and Split Image tabs.',
      'Set layout/gap or rows×columns grid.',
      'Generate and download combined image or tiles.',
    ],
    faqs: [{ question: 'Can I reorder images before combining?', answer: 'Yes, use the Up/Down buttons in the Combine list.' }],
  },
  {
    id: 'image-metadata',
    slug: 'image-metadata',
    name: 'Image Metadata Viewer & Stripper',
    category: 'utilities',
    description: 'Inspect dimensions, MIME, and JPEG EXIF tags, or export a clean EXIF-stripped copy.',
    engine: 'EXIF Parser + Canvas',
    processingMode: 'browser',
    status: 'available',
    phase: 6,
    phaseLabel: 'Available',
    inputs: ['JPG', 'PNG', 'WebP', 'GIF', 'BMP'],
    outputs: ['JSON', 'JPG', 'PNG', 'WEBP'],
    limitations: ['EXIF tag inspection parses standard JPEG APP1 headers; Canvas re-encoding strips all metadata.'],
    steps: [
      'Drop an image to inspect dimensions and EXIF tags.',
      'Copy the JSON report or click Strip EXIF & Export Clean Copy.',
    ],
    faqs: [{ question: 'Does stripping EXIF remove GPS location?', answer: 'Yes, re-encoding through Canvas removes all camera, software, and GPS tags.' }],
  },
  {
    id: 'image-frames',
    slug: 'image-frames',
    name: 'Image Frames',
    category: 'image-pdf',
    description: 'Wrap photos in Polaroid, gallery mat, drop shadow, double line, or film strip frames locally.',
    engine: 'HTML5 Canvas',
    processingMode: 'browser',
    status: 'available',
    phase: 6,
    phaseLabel: 'Available',
    inputs: ['PNG', 'JPG', 'WebP', 'GIF', 'BMP'],
    outputs: ['PNG', 'JPG', 'WEBP'],
    limitations: [
      'Drop shadow transparency is preserved on PNG and WebP; JPG fills the backdrop color.',
      'Very large images may take a moment to render on lower-power devices.',
    ],
    steps: [
      'Drop a local photo onto the workspace.',
      'Pick a frame style (Clean Mat, Polaroid, Gallery Frame, Drop Shadow, Double Line, or Film Strip).',
      'Adjust frame size, rounded inner corners, colors, and optional caption.',
      'Export the framed image as PNG, JPG, or WebP.',
    ],
    faqs: [
      {
        question: 'Does the preview match the downloaded frame?',
        answer: 'Yes, both the live preview and full-resolution export share the exact same Canvas frame renderer.',
      },
    ],
  },
  {
    id: 'image-enhancer',
    slug: 'image-enhancer',
    name: 'Image Enhancer',
    category: 'image-pdf',
    description: 'Smooth skin blemishes cleanly, sharpen detail, balance contrast, and reduce grain locally.',
    engine: 'HTML5 Canvas',
    processingMode: 'browser',
    status: 'available',
    phase: 6,
    phaseLabel: 'Available',
    inputs: ['PNG', 'JPG', 'WebP', 'GIF', 'BMP'],
    outputs: ['PNG', 'JPG', 'WEBP'],
    limitations: [
      'Uses deterministic local Canvas pixel processing (not cloud/AI generative reconstruction).',
      'Keeps original dimensions (for 1.5×–4× resolution enlargement, use Image Upscaler).',
    ],
    steps: [
      'Drop a local photo onto the workspace.',
      'Choose a preset (Original Color, Portrait Smooth, Auto Enhance, Crisp & Sharp, Bright & Vivid, Low-Light Clean) or tune sliders including Skin Smoothness.',
      'Drag the before/after divider to inspect improvements side by side.',
      'Export as PNG, JPG, or WebP.',
    ],
    faqs: [
      {
        question: 'Does Skin Smoothness blur eyes or hair?',
        answer: 'No, it uses an edge-preserving surface filter so spots and skin texture soften while high-contrast features stay sharp.',
      },
    ],
  },
  {
    id: 'image-upscaler',
    slug: 'image-upscaler',
    name: 'Image Upscaler',
    category: 'image-pdf',
    description: 'Enlarge images 1×, 1.5×, 2×, 3×, or 4× with Lanczos-3 resampling while preserving true colors.',
    engine: 'HTML5 Canvas (Lanczos-3)',
    processingMode: 'browser',
    status: 'available',
    phase: 6,
    phaseLabel: 'Available',
    inputs: ['PNG', 'JPG', 'WebP', 'GIF', 'BMP'],
    outputs: ['PNG', 'JPG', 'WEBP'],
    limitations: [
      'Uses deterministic Lanczos-3 interpolation + luminance sharpening (not cloud/AI hallucinated detail).',
      'Export resolution is capped at 6000 px on the longest side to keep browser memory safe.',
    ],
    steps: [
      'Drop an image onto the workspace.',
      'Choose a scale factor (1×, 1.5×, 2×, 3×, or 4×) and enhancement mode.',
      'Drag the before/after comparison divider and fine-tune Detail Sharpen, Skin Smoothness, or Compression Clean.',
      'Export as PNG, JPG, or WebP.',
    ],
    faqs: [
      {
        question: 'Does upscaling alter the original photo colors?',
        answer: 'No, the default Original Color mode keeps source hues untouched while sharpening edges cleanly.',
      },
    ],
  },
];

export const ROADMAP_PHASES = [
  { phase: '0 — Foundation', deliverables: 'Design tokens, Editorial UI, Directory, Shared Tool Template', status: 'Live' },
  { phase: '1 — Core Local Tools', deliverables: 'MP3 Cutter, Audio Extractor, Mute Video (FFmpeg.wasm)', status: 'Live' },
  { phase: '2 — Audio Expansion', deliverables: 'Audio Converter, Merger, Speed, Volume, Fade, Silence Sections', status: 'Live' },
  { phase: '3 — Video Editing', deliverables: 'Video Cutter, Converter, Resizer, Cropper', status: 'Live' },
  { phase: '4 — Heavy Operations', deliverables: 'Video Compressor, Merger, Video to GIF, GIF to MP4', status: 'Live' },
  { phase: '5 — Utilities', deliverables: 'Video Thumbnail, Image to PDF, Video & Audio Metadata', status: 'Live' },
  { phase: '6A — Image Studio (Canvas)', deliverables: 'Compress, Resize, Crop, Convert, Watermark, Filters, Transform, Combine/Split, EXIF Strip', status: 'Live' },
  { phase: '6B — Image Studio (WASM/JS)', deliverables: 'PDF to JPG/PNG, HEIC to JPG/PNG, Image OCR, Background Removal', status: 'Next' },
  { phase: '7 — Extension', deliverables: 'Manifest V3 Popup, Local File Integration, Settings', status: 'Planned' },
];

export const TOOL_CATEGORY_LABELS: Record<ToolCategory, string> = {
  audio: 'Audio',
  video: 'Video',
  'image-pdf': 'Image & PDF',
  utilities: 'Utilities',
};

export const EXECUTION_LABELS = {
  browser: 'In browser',
  server: 'Server-assisted',
} as const;

export interface PlatformToolRegistryEntry {
  id: 'youtube' | 'instagram';
  name: string;
  path: '/youtube' | '/instagram';
  processingMode: 'server';
  executionLabel: typeof EXECUTION_LABELS.server;
  description: string;
  retentionNote: string;
}

export const PLATFORM_TOOLS: PlatformToolRegistryEntry[] = [
  {
    id: 'youtube',
    name: 'YouTube Video & Audio Downloader',
    path: '/youtube',
    processingMode: 'server',
    executionLabel: EXECUTION_LABELS.server,
    description: 'Resolves public stream metadata and proxies/muxes selected formats via the stateless RazTool API.',
    retentionNote: 'Temporary muxing files in os.tmpdir() are deleted immediately after streaming completes or aborts.',
  },
  {
    id: 'instagram',
    name: 'Instagram Reels, Videos & Posts Downloader',
    path: '/instagram',
    processingMode: 'server',
    executionLabel: EXECUTION_LABELS.server,
    description: 'Fetches public Instagram media metadata and streams authorized media through the stateless RazTool API.',
    retentionNote: 'No submitted links or media files are stored permanently on the server.',
  },
];

export function getExecutionLabel(mode: 'browser' | 'server'): string {
  return EXECUTION_LABELS[mode];
}

export function getCategoryLabel(category: ToolCategory): string {
  return TOOL_CATEGORY_LABELS[category];
}

export function getRegistrySummary() {
  const localTools = MEDIA_TOOLS.filter((t) => t.processingMode === 'browser');
  const byCategory: Record<ToolCategory, MediaToolItem[]> = {
    audio: localTools.filter((t) => t.category === 'audio'),
    video: localTools.filter((t) => t.category === 'video'),
    'image-pdf': localTools.filter((t) => t.category === 'image-pdf'),
    utilities: localTools.filter((t) => t.category === 'utilities'),
  };
  return {
    localCount: localTools.length,
    platformCount: PLATFORM_TOOLS.length,
    localTools,
    byCategory,
    platformTools: PLATFORM_TOOLS,
  };
}
