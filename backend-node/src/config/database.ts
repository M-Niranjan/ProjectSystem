import { Sequelize } from 'sequelize';
import path from 'path';

const dbPath = process.env.SQLITE_STORAGE_PATH
  ? path.resolve(process.env.SQLITE_STORAGE_PATH)
  : path.resolve(__dirname, '../../database.sqlite');

export const sequelize = new Sequelize({
  dialect: 'sqlite',
  storage: dbPath,
  logging: false, // Set to console.log to see SQL queries if debugging
});

export const connectDB = async () => {
  try {
    await sequelize.authenticate();
    await sequelize.query('PRAGMA journal_mode = WAL;').catch(() => {});
    await sequelize.query('PRAGMA busy_timeout = 5000;').catch(() => {});
    console.log('SQLite Database connected successfully.');
  } catch (error) {
    console.error('Unable to connect to database:', error);
    process.exit(1);
  }
};
