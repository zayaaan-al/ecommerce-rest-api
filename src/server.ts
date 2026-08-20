import mongoose from 'mongoose';
import app from './app';
import { config } from './config';

mongoose.connect(config.MONGO_URI).then(() => {
  app.listen(config.PORT, () => console.log(`API listening on port ${config.PORT}`));
}).catch(error => {
  console.error('MongoDB connection failed', error);
  process.exit(1);
});
