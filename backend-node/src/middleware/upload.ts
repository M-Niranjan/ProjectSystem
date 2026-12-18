import multer from 'multer';
import path from 'path';
import fs from 'fs';
import os from 'os';

const isVercel = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
const uploadDir = process.env.UPLOAD_DIR
  ? path.resolve(process.env.UPLOAD_DIR)
  : isVercel
  ? path.join(os.tmpdir(), 'uploads')
  : path.resolve(__dirname, '../../uploads');

if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, uploadDir);
  },
  filename: (_req, file, cb) => {
    const safeBase = path.basename(file.originalname || 'file').replace(/[^a-zA-Z0-9._-]/g, '_');
    const uniqueSuffix = Date.now() + '_' + safeBase;
    cb(null, uniqueSuffix);
  },
});

const ALLOWED_EXTENSIONS = new Set([
  '.pdf', '.png', '.jpg', '.jpeg', '.webp', '.gif',
  '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.txt', '.csv', '.zip',
  '.mp3', '.wav', '.ogg', '.webm', '.m4a', '.mp4', '.mov', '.mkv',
]);

const BLOCKED_EXTENSIONS = new Set([
  '.html', '.htm', '.svg', '.js', '.mjs', '.cjs', '.exe', '.bat', '.cmd', '.sh', '.ps1', '.php', '.jsp', '.asp',
]);

export const validateFileSignature = (filePath: string, originalName: string): boolean => {
  try {
    const ext = path.extname(originalName || '').toLowerCase();
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(12);
    const bytesRead = fs.readSync(fd, buf, 0, 12, 0);
    fs.closeSync(fd);
    if (bytesRead === 0) return false;

    if (ext === '.pdf') {
      return buf.slice(0, 4).toString('ascii') === '%PDF';
    }
    if (ext === '.png') {
      return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    }
    if (ext === '.jpg' || ext === '.jpeg') {
      return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    }
    if (ext === '.gif') {
      return buf.slice(0, 4).toString('ascii') === 'GIF8';
    }
    if (ext === '.webp') {
      return buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP';
    }
    if (ext === '.zip' || ext === '.docx' || ext === '.xlsx') {
      return buf[0] === 0x50 && buf[1] === 0x4b;
    }
    return true;
  } catch {
    return false;
  }
};

export const upload = multer({
  storage,
  limits: { fileSize: 20 * 1024 * 1024 }, // 20 MB max file size
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (BLOCKED_EXTENSIONS.has(ext) || (ext && !ALLOWED_EXTENSIONS.has(ext))) {
      const err: any = new Error(`File type '${ext || 'unknown'}' is not permitted.`);
      err.status = 400;
      return cb(err);
    }
    cb(null, true);
  },
});

export const uploadPdf = multer({
  storage,
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const isPdf = file.mimetype === 'application/pdf' || file.originalname.toLowerCase().endsWith('.pdf');
    if (isPdf) {
      cb(null, true);
    } else {
      const err: any = new Error('Please upload a valid PDF file. Only PDF documents are accepted.');
      err.status = 400;
      cb(err);
    }
  },
});
