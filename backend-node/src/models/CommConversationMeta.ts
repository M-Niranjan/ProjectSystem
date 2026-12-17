import { DataTypes, Model, Optional } from 'sequelize';
import { sequelize } from '../config/database';

export interface CommConversationMetaAttributes {
  conversationId: string;
  organizationId: string;
  type: string;
  title?: string | null;
  participantIds?: string | null; // JSON string[]
  lastMessageId?: string | null;
  lastMessageText?: string | null;
  lastMessageAt?: Date | null;
  lastSenderId?: string | null;
  lastSenderName?: string | null;
  lastMessageStatus?: string | null;
  unreadCounts?: string | null; // JSON Record<string, number>
  unreadRevision?: number;
  readPositions?: string | null; // JSON Record<string, number>
  directKey?: string | null;
  mutedBy?: string | null; // JSON string[]
  archivedBy?: string | null; // JSON string[]
  pinnedBy?: string | null; // JSON string[]
  createdAt?: Date;
  updatedAt?: Date;
}

export interface CommConversationMetaCreationAttributes
  extends Optional<
    CommConversationMetaAttributes,
    | 'title'
    | 'participantIds'
    | 'lastMessageId'
    | 'lastMessageText'
    | 'lastMessageAt'
    | 'lastSenderId'
    | 'lastSenderName'
    | 'lastMessageStatus'
    | 'unreadCounts'
    | 'unreadRevision'
    | 'readPositions'
    | 'directKey'
    | 'mutedBy'
    | 'archivedBy'
    | 'pinnedBy'
  > {}

export class CommConversationMeta
  extends Model<CommConversationMetaAttributes, CommConversationMetaCreationAttributes>
  implements CommConversationMetaAttributes
{
  declare conversationId: string;
  declare organizationId: string;
  declare type: string;
  declare title: string | null;
  declare participantIds: string | null;
  declare lastMessageId: string | null;
  declare lastMessageText: string | null;
  declare lastMessageAt: Date | null;
  declare lastSenderId: string | null;
  declare lastSenderName: string | null;
  declare lastMessageStatus: string | null;
  declare unreadCounts: string | null;
  declare unreadRevision: number;
  declare readPositions: string | null;
  declare directKey: string | null;
  declare mutedBy: string | null;
  declare archivedBy: string | null;
  declare pinnedBy: string | null;

  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

CommConversationMeta.init(
  {
    conversationId: {
      type: DataTypes.STRING,
      primaryKey: true,
    },
    organizationId: {
      type: DataTypes.STRING,
      allowNull: false,
      defaultValue: 'org_default',
    },
    type: {
      type: DataTypes.STRING,
      allowNull: false,
      defaultValue: 'dm',
    },
    title: DataTypes.STRING,
    participantIds: DataTypes.TEXT,
    lastMessageId: DataTypes.STRING,
    lastMessageText: DataTypes.TEXT,
    lastMessageAt: DataTypes.DATE,
    lastSenderId: DataTypes.STRING,
    lastSenderName: DataTypes.STRING,
    lastMessageStatus: {
      type: DataTypes.STRING,
      defaultValue: 'sent',
    },
    unreadCounts: DataTypes.TEXT,
    unreadRevision: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
    readPositions: DataTypes.TEXT,
    directKey: {
      type: DataTypes.STRING,
      allowNull: true,
    },
    mutedBy: DataTypes.TEXT,
    archivedBy: DataTypes.TEXT,
    pinnedBy: DataTypes.TEXT,
  },
  {
    sequelize,
    tableName: 'comm_conversations',
    indexes: [
      { fields: ['organizationId', 'lastMessageAt'] },
      { name: 'comm_conversations_direct_key', unique: true, fields: ['directKey'] },
    ],
  }
);
