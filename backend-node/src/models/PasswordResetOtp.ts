import { DataTypes, Model, Optional } from 'sequelize';
import { sequelize } from '../config/database';

export interface PasswordResetOtpAttributes {
  id: number;
  email: string;
  otpHash: string;
  expiresAt: Date;
  lastSentAt: Date;
  attempts: number;
  usedAt?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface PasswordResetOtpCreationAttributes
  extends Optional<PasswordResetOtpAttributes, 'id' | 'attempts' | 'usedAt'> {}

export class PasswordResetOtp
  extends Model<PasswordResetOtpAttributes, PasswordResetOtpCreationAttributes>
  implements PasswordResetOtpAttributes
{
  declare id: number;
  declare email: string;
  declare otpHash: string;
  declare expiresAt: Date;
  declare lastSentAt: Date;
  declare attempts: number;
  declare usedAt: Date | null;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

PasswordResetOtp.init(
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    email: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    otpHash: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    expiresAt: {
      type: DataTypes.DATE,
      allowNull: false,
    },
    lastSentAt: {
      type: DataTypes.DATE,
      allowNull: false,
    },
    attempts: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
    usedAt: {
      type: DataTypes.DATE,
      allowNull: true,
      defaultValue: null,
    },
  },
  {
    sequelize,
    tableName: 'password_reset_otps',
    indexes: [{ fields: ['email'] }],
  }
);
