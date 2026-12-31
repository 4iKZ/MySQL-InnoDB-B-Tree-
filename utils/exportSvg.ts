const DEFAULT_EXPORT_PADDING = 24;
const DEFAULT_FALLBACK_WIDTH = 800;
const DEFAULT_FALLBACK_HEIGHT = 600;
const OBJECT_URL_REVOKE_DELAY_MS = 1000;

interface ExportBounds {
  x: number;
  y: number;
  width: number;
  height: number;
  fromContentBBox: boolean;
}

interface PreparedSvg {
  markup: string;
  width: number;
  height: number;
}

const parsePositiveNumber = (value: string | null): number | null => {
  if (!value) return null;
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};

const parseViewBox = (viewBoxAttr: string | null): Omit<ExportBounds, 'fromContentBBox'> | null => {
  if (!viewBoxAttr) return null;
  const parts = viewBoxAttr
    .trim()
    .split(/[\s,]+/)
    .map(part => Number.parseFloat(part));
  if (parts.length !== 4 || parts.some(part => !Number.isFinite(part))) {
    return null;
  }
  const [x, y, width, height] = parts;
  if (width <= 0 || height <= 0) return null;
  return { x, y, width, height };
};

const findContentGroup = (svgEl: SVGSVGElement): SVGGElement | null => {
  return svgEl.querySelector<SVGGElement>('g[data-export-root="true"]') ?? svgEl.querySelector<SVGGElement>('g');
};

const computeExportBounds = (svgElement: SVGSVGElement): ExportBounds => {
  const liveContentGroup = findContentGroup(svgElement);
  if (liveContentGroup && typeof liveContentGroup.getBBox === 'function') {
    try {
      const bbox = liveContentGroup.getBBox();
      if (
        Number.isFinite(bbox.x) &&
        Number.isFinite(bbox.y) &&
        Number.isFinite(bbox.width) &&
        Number.isFinite(bbox.height) &&
        bbox.width > 0 &&
        bbox.height > 0
      ) {
        return {
          x: bbox.x - DEFAULT_EXPORT_PADDING,
          y: bbox.y - DEFAULT_EXPORT_PADDING,
          width: bbox.width + DEFAULT_EXPORT_PADDING * 2,
          height: bbox.height + DEFAULT_EXPORT_PADDING * 2,
          fromContentBBox: true,
        };
      }
    } catch {
      // Fall back to viewBox / attribute dimensions in non-layout environments.
    }
  }

  const parsedViewBox = parseViewBox(svgElement.getAttribute('viewBox'));
  if (parsedViewBox) {
    return { ...parsedViewBox, fromContentBBox: false };
  }

  const attrWidth = parsePositiveNumber(svgElement.getAttribute('width'));
  const attrHeight = parsePositiveNumber(svgElement.getAttribute('height'));
  if (attrWidth && attrHeight) {
    return { x: 0, y: 0, width: attrWidth, height: attrHeight, fromContentBBox: false };
  }

  if (typeof svgElement.getBoundingClientRect === 'function') {
    try {
      const rect = svgElement.getBoundingClientRect();
      if (
        Number.isFinite(rect.width) &&
        Number.isFinite(rect.height) &&
        rect.width > 0 &&
        rect.height > 0
      ) {
        return { x: 0, y: 0, width: rect.width, height: rect.height, fromContentBBox: false };
      }
    } catch {
      // Ignore layout measurement failures.
    }
  }

  return {
    x: 0,
    y: 0,
    width: DEFAULT_FALLBACK_WIDTH,
    height: DEFAULT_FALLBACK_HEIGHT,
    fromContentBBox: false,
  };
};

const prepareExportSvg = (svgElement: SVGSVGElement, backgroundColor?: string): PreparedSvg => {
  const clone = svgElement.cloneNode(true) as SVGSVGElement;
  const bounds = computeExportBounds(svgElement);
  const width = Math.max(1, Math.ceil(bounds.width));
  const height = Math.max(1, Math.ceil(bounds.height));

  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('viewBox', `${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}`);
  clone.setAttribute('width', String(width));
  clone.setAttribute('height', String(height));

  if (!clone.style.fontFamily) {
    clone.style.fontFamily = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
  }

  if (bounds.fromContentBBox) {
    const clonedContentGroup = findContentGroup(clone);
    if (clonedContentGroup) {
      clonedContentGroup.removeAttribute('transform');
    }
  }

  if (backgroundColor) {
    const bgRect = clone.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'rect');
    bgRect.setAttribute('x', String(bounds.x));
    bgRect.setAttribute('y', String(bounds.y));
    bgRect.setAttribute('width', String(bounds.width));
    bgRect.setAttribute('height', String(bounds.height));
    bgRect.setAttribute('fill', backgroundColor);

    const defsEl = clone.querySelector('defs');
    if (defsEl && defsEl.nextSibling) {
      clone.insertBefore(bgRect, defsEl.nextSibling);
    } else if (defsEl) {
      clone.appendChild(bgRect);
    } else {
      clone.insertBefore(bgRect, clone.firstChild);
    }
  }

  const serializer = new XMLSerializer();
  const markup = serializer.serializeToString(clone);
  return { markup, width, height };
};

const triggerBlobDownload = (blob: Blob, filename: string): void => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, OBJECT_URL_REVOKE_DELAY_MS);
};

export const exportSvgFile = (
  svgElement: SVGSVGElement,
  filename: string,
  backgroundColor?: string
): void => {
  const { markup } = prepareExportSvg(svgElement, backgroundColor);
  const blob = new Blob([markup], { type: 'image/svg+xml;charset=utf-8' });
  triggerBlobDownload(blob, filename);
};

export const exportPngFile = async (
  svgElement: SVGSVGElement,
  filename: string,
  backgroundColor?: string,
  scale = 2
): Promise<void> => {
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 2;
  const { markup, width, height } = prepareExportSvg(svgElement, backgroundColor);
  const svgBlob = new Blob([markup], { type: 'image/svg+xml;charset=utf-8' });
  const svgUrl = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.decoding = 'async';
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Failed to rasterize SVG image for PNG export.'));
      image.src = svgUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * safeScale));
    canvas.height = Math.max(1, Math.round(height * safeScale));

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Failed to acquire 2D canvas context for PNG export.');
    }

    if (backgroundColor) {
      ctx.fillStyle = backgroundColor;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(blob => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('Canvas failed to produce PNG blob.'));
        }
      }, 'image/png');
    });

    triggerBlobDownload(pngBlob, filename);
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
};
