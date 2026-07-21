import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import path from 'path';
import { config } from './config';
import { cardStatusRouter } from './routes/cardStatus';
import { startSweeper } from './stores/sessionStore';

const app = express();

app.use(cors({ origin: true, credentials: true }));
app.use(express.json());
app.use(cookieParser());

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok' });
});

app.use('/api/card', cardStatusRouter);

const webDist = path.resolve(__dirname, '../../web/dist');
app.use(express.static(webDist));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api')) {
    next();
    return;
  }
  res.sendFile(path.join(webDist, 'index.html'), (err) => {
    if (err) next();
  });
});

startSweeper();

app.listen(config.port, () => {
  console.log(`Shell Driver Assist server listening on port ${config.port}`);
});
