import { DataTypes, Model, Optional } from 'sequelize';
import { sequelize } from '../config/database';

export interface UserPresenceAttributes {
  userId: string;
  sqlUserId?: number | null;
  organizationId: string;
  isOnline: boolean;
  status: 'online' | 'away' | 'busy' | 'offline' | string;
  lastSeen: Date;
  lastHeartbeatAt: Date;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface UserPresenceCreationAttributes
  extends Optional<UserPresenceAttributes, 'sqlUserId' | 'isOnline' | 'status' | 'lastSeen' | 'lastHeartbeatAt'> {}

export class UserPresence
  extends Model<UserPresenceAttributes, UserPresenceCreationAttributes>
  implements UserPresenceAttributes
{
  declare userId: string;
  declare sqlUserId: number | null;
  declare organizationId: string;
  declare isOnline: boolean;
  declare status: string;
  declare lastSeen: Date;
  declare lastHeartbeatAt: Date;

  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

UserPresence.init(
  {
    userId: {
      type: DataTypes.STRING,
      primaryKey: true,
    },
    sqlUserId: {
      type: DataTypes.INTEGER,
      allowNull: true,
    },
    organizationId: {
      type: DataTypes.STRING,
      allowNull: false,
      defaultValue: 'org_default',
    },
    isOnline: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    status: {
      type: DataTypes.STRING,
      allowNull: false,
      defaultValue: 'offline',
    },
    lastSeen: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
    lastHeartbeatAt: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
  },
  {
    sequelize,
    tableName: 'user_presence',
    indexes: [
      { fields: ['organizationId', 'isOnline'] },
      { fields: ['sqlUserId'] },
    ],
  }
);
