import mongoose from 'mongoose';

export async function connectDB(uri) {
  mongoose.set('strictQuery', true);
  await mongoose.connect(uri, {
    maxPoolSize: 50,
    serverSelectionTimeoutMS: 8000,
  });
  console.log(
    `[DB] Connected to MongoDB: ${mongoose.connection.host}/${mongoose.connection.name}`
  );
}

export async function pingDB() {
  if (mongoose.connection.readyState !== 1) return false;
  try {
    await mongoose.connection.db.admin().ping();
    return true;
  } catch {
    return false;
  }
}
