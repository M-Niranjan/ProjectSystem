import { DataTypes, Model, Optional } from 'sequelize';
import { sequelize } from '../config/database';

export interface CommReceiptEntry {
  userId: string;
  name?: string;
  at: string;
}

export interface CommMessageAttributes {
  id: string;
  clientTempId?: string | null;
  conversationId: string;
  organizationId: string;
  conversationType: 'dm' | 'channel' | 'team' | string;
  senderId: string;
  senderName: string;
  senderPhoto?: string | null;
  senderRole?: string | null;
  recipientId?: string | null;
  participantIds?: string | null; // JSON string[]
  content: string;
  messageType: string;
  fileUrl?: string | null;
  fileName?: string | null;
  fileType?: string | null;
  fileSize?: number | null;
  replyTo?: string | null; // JSON { id, senderName, content }
  forwardedFrom?: string | null; // JSON { messageId, senderName }
  status: 'sent' | 'delivered' | 'read' | string;
  sentAt: Date;
  deliveredAt?: Date | null;
  readAt?: Date | null;
  deliveredTo?: string | null; // JSON CommReceiptEntry[]
  readBy?: string | null; // JSON CommReceiptEntry[]
  reactions?: string | null; // JSON Record<string, string[]>
  isEdited: boolean;
  editedAt?: Date | null;
  isDeleted: boolean;
  deletedFor?: string | null; // JSON string[]
  isPinned: boolean;
  pinnedBy?: string | null;
  starredBy?: string | null; // JSON string[]
  createdAt?: Date;
  updatedAt?: Date;
}

export interface CommMessageCreationAttributes
  extends Optional<
    CommMessageAttributes,
    | 'clientTempId'
    | 'senderPhoto'
    | 'senderRole'
    | 'recipientId'
    | 'participantIds'
    | 'messageType'
    | 'fileUrl'
    | 'fileName'
    | 'fileType'
    | 'fileSize'
    | 'replyTo'
    | 'forwardedFrom'
    | 'status'
    | 'deliveredAt'
    | 'readAt'
    | 'deliveredTo'
    | 'readBy'
    | 'reactions'
    | 'isEdited'
    | 'editedAt'
    | 'isDeleted'
    | 'deletedFor'
    | 'isPinned'
    | 'pinnedBy'
    | 'starredBy'
  > {}

export class CommMessage
  extends Model<CommMessageAttributes, CommMessageCreationAttributes>
  implements CommMessageAttributes
{
  declare id: string;
  declare clientTempId: string | null;
  declare conversationId: string;
  declare organizationId: string;
  declare conversationType: string;
  declare senderId: string;
  declare senderName: string;
  declare senderPhoto: string | null;
  declare senderRole: string | null;
  declare recipientId: string | null;
  declare participantIds: string | null;
  declare content: string;
  declare messageType: string;
  declare fileUrl: string | null;
  declare fileName: string | null;
  declare fileType: string | null;
  declare fileSize: number | null;
  declare replyTo: string | null;
  declare forwardedFrom: string | null;
  declare status: string;
  declare sentAt: Date;
  declare deliveredAt: Date | null;
  declare readAt: Date | null;
  declare deliveredTo: string | null;
  declare readBy: string | null;
  declare reactions: string | null;
  declare isEdited: boolean;
  declare editedAt: Date | null;
  declare isDeleted: boolean;
  declare deletedFor: string | null;
  declare isPinned: boolean;
  declare pinnedBy: string | null;
  declare starredBy: string | null;

  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

CommMessage.init(
  {
    id: {
      type: DataTypes.STRING,
      primaryKey: true,
    },
    clientTempId: {
      type: DataTypes.STRING,
      allowNull: true,
    },
    conversationId: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    organizationId: {
      type: DataTypes.STRING,
      allowNull: false,
      defaultValue: 'org_default',
    },
    conversationType: {
      type: DataTypes.STRING,
      allowNull: false,
      defaultValue: 'dm',
    },
    senderId: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    senderName: {
      type: DataTypes.STRING,
      allowNull: false,
      defaultValue: 'User',
    },
    senderPhoto: DataTypes.TEXT,
    senderRole: DataTypes.STRING,
    recipientId: DataTypes.STRING,
    participantIds: DataTypes.TEXT,
    content: {
      type: DataTypes.TEXT,
      allowNull: false,
      defaultValue: '',
    },
    messageType: {
      type: DataTypes.STRING,
      allowNull: false,
      defaultValue: 'text',
    },
    fileUrl: DataTypes.TEXT,
    fileName: DataTypes.STRING,
    fileType: DataTypes.STRING,
    fileSize: DataTypes.INTEGER,
    replyTo: DataTypes.TEXT,
    forwardedFrom: DataTypes.TEXT,
    status: {
      type: DataTypes.STRING,
      allowNull: false,
      defaultValue: 'sent',
    },
    sentAt: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
    deliveredAt: DataTypes.DATE,
    readAt: DataTypes.DATE,
    deliveredTo: DataTypes.TEXT,
    readBy: DataTypes.TEXT,
    reactions: DataTypes.TEXT,
    isEdited: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    editedAt: DataTypes.DATE,
    isDeleted: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    deletedFor: DataTypes.TEXT,
    isPinned: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    pinnedBy: DataTypes.STRING,
    starredBy: DataTypes.TEXT,
  },
  {
    sequelize,
    tableName: 'comm_messages',
    indexes: [
      { fields: ['conversationId', 'sentAt'] },
      { fields: ['organizationId', 'conversationId'] },
      { fields: ['recipientId', 'status'] },
      { unique: true, fields: ['organizationId', 'conversationId', 'senderId', 'clientTempId'] },
    ],
  }
);
