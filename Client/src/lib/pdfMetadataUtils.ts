import { PDFDict, PDFDocument, PDFName } from 'pdf-lib';

export interface PdfTagsState {
  title: string;
  author: string;
  subject: string;
  keywords: string;
  creator: string;
  producer: string;
}

export const EMPTY_PDF_TAGS: PdfTagsState = {
  title: '',
  author: '',
  subject: '',
  keywords: '',
  creator: '',
  producer: '',
};

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export interface XmpMetadataFields extends Partial<PdfTagsState> {
  createDateIso?: string;
  modifyDateIso?: string;
}

/** Build a UTF-8 XMP RDF XML packet matching the PDF Info dictionary fields. */
export function buildXmpMetadataXml(fields: XmpMetadataFields): string {
  const parts: string[] = [];
  if (fields.title?.trim()) {
    parts.push(
      `      <dc:title><rdf:Alt><rdf:li xml:lang="x-default">${escapeXml(fields.title.trim())}</rdf:li></rdf:Alt></dc:title>`
    );
  }
  if (fields.author?.trim()) {
    parts.push(
      `      <dc:creator><rdf:Seq><rdf:li>${escapeXml(fields.author.trim())}</rdf:li></rdf:Seq></dc:creator>`
    );
  }
  if (fields.subject?.trim()) {
    parts.push(
      `      <dc:description><rdf:Alt><rdf:li xml:lang="x-default">${escapeXml(fields.subject.trim())}</rdf:li></rdf:Alt></dc:description>`
    );
  }
  if (fields.keywords?.trim()) {
    parts.push(`      <pdf:Keywords>${escapeXml(fields.keywords.trim())}</pdf:Keywords>`);
  }
  if (fields.producer?.trim()) {
    parts.push(`      <pdf:Producer>${escapeXml(fields.producer.trim())}</pdf:Producer>`);
  }
  if (fields.creator?.trim()) {
    parts.push(`      <xmp:CreatorTool>${escapeXml(fields.creator.trim())}</xmp:CreatorTool>`);
  }
  if (fields.createDateIso) {
    parts.push(`      <xmp:CreateDate>${escapeXml(fields.createDateIso)}</xmp:CreateDate>`);
  }
  if (fields.modifyDateIso) {
    parts.push(`      <xmp:ModifyDate>${escapeXml(fields.modifyDateIso)}</xmp:ModifyDate>`);
  }

  return [
    '<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?>',
    '<x:xmpmeta xmlns:x="adobe:ns:meta/">',
    '  <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">',
    '    <rdf:Description rdf:about=""',
    '      xmlns:dc="http://purl.org/dc/elements/1.1/"',
    '      xmlns:pdf="http://ns.adobe.com/pdf/1.3/"',
    '      xmlns:xmp="http://ns.adobe.com/xap/1.0/">',
    ...parts,
    '    </rdf:Description>',
    '  </rdf:RDF>',
    '</x:xmpmeta>',
    '<?xpacket end="w"?>',
  ].join('\n');
}

export interface ApplyPdfMetadataResult {
  bytes: Uint8Array;
  createdIso?: string;
  modifiedIso?: string;
}

/**
 * Strip all Info dictionary entries (including dates) & XMP Metadata stream,
 * or update Info fields while syncing an updated XMP stream alongside them.
 */
export async function applyPdfMetadata(
  pdfBytes: ArrayBuffer | Uint8Array,
  options: { mode: 'strip' } | { mode: 'update'; tags: PdfTagsState; now?: Date }
): Promise<ApplyPdfMetadataResult> {
  const doc = await PDFDocument.load(pdfBytes, { updateMetadata: false });
  const infoDict = (doc as unknown as { getInfoDict: () => PDFDict }).getInfoDict();

  if (options.mode === 'strip') {
    for (const key of Array.from(infoDict.keys())) {
      infoDict.delete(key);
    }
    delete doc.context.trailerInfo.Info;
    doc.catalog.delete(PDFName.of('Metadata'));
    const bytes = await doc.save({ updateFieldAppearances: false });
    return { bytes };
  }

  const { tags, now = new Date() } = options;
  const setOrDelete = (key: string, val: string, setter: (v: string) => void) => {
    const trimmed = val.trim();
    if (trimmed) setter(trimmed);
    else infoDict.delete(PDFName.of(key));
  };

  setOrDelete('Title', tags.title, (v) => doc.setTitle(v));
  setOrDelete('Author', tags.author, (v) => doc.setAuthor(v));
  setOrDelete('Subject', tags.subject, (v) => doc.setSubject(v));
  const kw = tags.keywords.trim();
  if (kw) doc.setKeywords([kw]);
  else infoDict.delete(PDFName.of('Keywords'));
  setOrDelete('Creator', tags.creator, (v) => doc.setCreator(v));
  setOrDelete('Producer', tags.producer, (v) => doc.setProducer(v));

  doc.setModificationDate(now);
  const createdIso = doc.getCreationDate()?.toISOString();
  const modifiedIso = doc.getModificationDate()?.toISOString();

  const xmpXml = buildXmpMetadataXml({
    ...tags,
    createDateIso: createdIso,
    modifyDateIso: modifiedIso,
  });
  const xmpBytes = new TextEncoder().encode(xmpXml);
  const xmpStream = doc.context.stream(xmpBytes, {
    Type: PDFName.of('Metadata'),
    Subtype: PDFName.of('XML'),
  });
  doc.catalog.set(PDFName.of('Metadata'), doc.context.register(xmpStream));

  const bytes = await doc.save({ updateFieldAppearances: false });
  return { bytes, createdIso, modifiedIso };
}
