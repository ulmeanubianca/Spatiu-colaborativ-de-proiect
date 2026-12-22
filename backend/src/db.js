import { Sequelize } from 'sequelize';

// Baza de date este un singur fișier; testele pot folosi alta prin DB_FILE
export const sequelize = new Sequelize({
  dialect: 'sqlite',
  storage: process.env.DB_FILE || 'database.sqlite',
  logging: false,
});
