export const UPLOAD_BATCH_SIZE = 1;

type CompressOptions = {
  maxDimension?: number;
  quality?: number;
  minSizeToCompress?: number;
};

export const chunkFiles = (files: FileList | File[], size = UPLOAD_BATCH_SIZE) => {
  const list = Array.from(files);
  const chunks: File[][] = [];

  for (let index = 0; index < list.length; index += size) {
    chunks.push(list.slice(index, index + size));
  }

  return chunks;
};

const loadImage = (file: File) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`Nao foi possivel ler a imagem ${file.name}.`));
    };
    image.src = url;
  });

const getOutputName = (name: string) => name.replace(/\.[^.]+$/, "") + ".jpg";

export const compressImageFile = async (file: File, options: CompressOptions = {}) => {
  const { maxDimension = 2600, quality = 0.84, minSizeToCompress = 2 * 1024 * 1024 } = options;

  if (!file.type.startsWith("image/") || file.type === "image/gif" || file.size < minSizeToCompress) {
    return file;
  }

  const image = await loadImage(file);
  const scale = Math.min(1, maxDimension / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = Math.max(1, Math.round(image.naturalHeight * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const context = canvas.getContext("2d");
  if (!context) return file;

  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  if (!blob || blob.size >= file.size) return file;

  return new File([blob], getOutputName(file.name), {
    type: "image/jpeg",
    lastModified: file.lastModified,
  });
};

export const prepareUploadFiles = async (files: FileList | File[], options?: CompressOptions) => {
  const prepared: File[] = [];

  for (const file of Array.from(files)) {
    prepared.push(await compressImageFile(file, options));
  }

  return prepared;
};
