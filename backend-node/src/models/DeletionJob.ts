import { DataTypes, Model, Optional } from 'sequelize';
import { sequelize } from '../config/database';

export type DeletionJobStatus =
  | 'VERIFYING'
  | 'DELETING_LOCAL'
  | 'CLEANING_FIREBASE'
  | 'COMPLETED'
  | 'FAILED';

export interface DeletionJobAttributes {
  id: string;
  correlationId: string;
  organizationId: string;
  targetId: string;
  targetUid?: string | null;
  targetEmail?: string | null;
  requestedById: number;
  status: DeletionJobStatus;
  attempts: number;
  stagesJson?: string | null;
  lastError?: string | null;
  completedAt?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface DeletionJobCreationAttributes
  extends Optional<DeletionJobAttributes, 'attempts' | 'stagesJson' | 'lastError' | 'completedAt'> {}

export class DeletionJob
  extends Model<DeletionJobAttributes, DeletionJobCreationAttributes>
  implements DeletionJobAttributes
{
  declare id: string;
  declare correlationId: string;
  declare organizationId: string;
  declare targetId: string;
  declare targetUid: string | null;
  declare targetEmail: string | null;
  declare requestedById: number;
  declare status: DeletionJobStatus;
  declare attempts: number;
  declare stagesJson: string | null;
  declare lastError: string | null;
  declare completedAt: Date | null;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

DeletionJob.init(
  {
    id: {
      type: DataTypes.STRING,
      primaryKey: true,
    },
    correlationId: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    organizationId: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    targetId: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    targetUid: DataTypes.STRING,
    targetEmail: DataTypes.STRING,
    requestedById: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    status: {
      type: DataTypes.STRING,
      allowNull: false,
      defaultValue: 'VERIFYING',
    },
    attempts: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
    stagesJson: DataTypes.TEXT,
    lastError: DataTypes.TEXT,
    completedAt: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: 'deletion_jobs',
  }
);
