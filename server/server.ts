import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import youtubeRouter from "./routes/youtubeRouter"
import instagramRouter from "./routes/instagramRouter"

dotenv.config();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
const port = process.env.PORT || 4000;

const allowedOrigins = (process.env.ALLOWED_ORIGIN || '')
  .split(',')
  .map((x) => x.trim())
  .filter(Boolean);

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

app.use(
  cors({
    origin(origin, callback) {
      if (!origin) return callback(null, true);
      if (allowedOrigins.includes(origin)) return callback(null, true);
      if (
        process.env.NODE_ENV !== 'production' &&
        allowedOrigins.length === 0 &&
        /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)
      ) {
        return callback(null, true);
      }
      return callback(new Error('Not allowed by CORS'));
    },
  })
);
app.use(express.json({ limit: '100kb' }));

// Routes
app.use("/api/youtube", youtubeRouter);
app.use("/api/instagram", instagramRouter);

// Health & base routes
app.get("/health", (_req, res) => {
  res.status(200).json({ status: "ok", uptime: process.uptime() });
});

app.get("/", (_req, res) => {
  res.send({
    message: "Welcome to RazTube",
  });
});

app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err.message === 'Not allowed by CORS') {
    return res.status(403).json({ success: false, error: 'CORS_FORBIDDEN', message: 'Origin not allowed' });
  }
  console.error('Unhandled server error:', err.message);
  return res.status(500).json({ success: false, error: 'INTERNAL_ERROR', message: 'Internal server error' });
});

const server = app.listen(port, () => {
  console.log(`Backend server listening at http://localhost:${port}`);
});

function shutdown(signal: string) {
  console.log(`Received ${signal}, shutting down gracefully...`);
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));