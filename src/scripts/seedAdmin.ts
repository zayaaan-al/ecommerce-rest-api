import mongoose from 'mongoose';
import { config } from '../config';
import { User } from '../models';
import { hashPassword } from '../auth';

async function main() {
  await mongoose.connect(config.MONGO_URI);
  const existing = await User.findOne({ email: config.ADMIN_EMAIL });
  if (existing) {
    console.log(`Admin already exists: ${config.ADMIN_EMAIL}`);
  } else {
    await User.create({ name: 'Administrator', email: config.ADMIN_EMAIL, passwordHash: await hashPassword(config.ADMIN_PASSWORD), role: 'admin' });
    console.log(`Created admin: ${config.ADMIN_EMAIL}`);
  }
  await mongoose.disconnect();
}
main().catch(error => { console.error(error); process.exit(1); });
