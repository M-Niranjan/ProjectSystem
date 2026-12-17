import { DataTypes, QueryTypes, Sequelize } from 'sequelize';

let activeMigration: Promise<void> | null = null;

function createDirectKey(
  organizationId: string,
  firstUserId: string,
  secondUserId: string
): string | null {
  if (!organizationId || !firstUserId || !secondUserId || firstUserId === secondUserId) {
    return null;
  }
  return JSON.stringify([organizationId, ...[firstUserId, secondUserId].sort()]);
}

async function ensureColumnsForTable(
  sequelize: Sequelize,
  tableName: string,
  columnDefs: Record<string, { type: any; allowNull?: boolean; defaultValue?: any }>
): Promise<void> {
  const queryInterface = sequelize.getQueryInterface();
  await sequelize.transaction(async (transaction) => {
    const tables = await sequelize.query<{ name: string }>(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name = :tableName`,
      {
        replacements: { tableName },
        type: QueryTypes.SELECT,
        transaction,
      }
    );

    if (tables.length === 0) {
      return;
    }

    const existingCols = await queryInterface.describeTable(tableName);
    for (const [colName, colDef] of Object.entries(columnDefs)) {
      if (!Object.prototype.hasOwnProperty.call(existingCols, colName)) {
        await queryInterface.addColumn(tableName, colName, colDef, { transaction });
        console.info(`Migration: ${tableName}.${colName} column added`);
      }
    }
  });
}

async function backfillDirectKeysSafely(sequelize: Sequelize): Promise<void> {
  const tables = await sequelize.query<{ name: string }>(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'comm_conversations'`,
    { type: QueryTypes.SELECT }
  );
  if (tables.length === 0) return;

  const rows = await sequelize.query<{
    conversationId: string;
    organizationId: string;
    type: string;
    participantIds: string | null;
    directKey: string | null;
  }>(
    `SELECT conversationId, organizationId, type, participantIds, directKey FROM comm_conversations WHERE type = 'dm'`,
    { type: QueryTypes.SELECT }
  );

  const seenKeys = new Map<string, string>();
  for (const r of rows) {
    if (r.directKey) {
      seenKeys.set(r.directKey, r.conversationId);
    }
  }

  for (const r of rows) {
    if (r.directKey) continue;
    let participants: string[] = [];
    try {
      participants = r.participantIds ? JSON.parse(r.participantIds) : [];
    } catch {
      participants = [];
    }
    const uniqueParts = Array.from(new Set(participants.map(String).filter(Boolean)));
    if (uniqueParts.length < 2) continue;

    const candidateKey = createDirectKey(
      r.organizationId || 'org_default',
      uniqueParts[0],
      uniqueParts[1]
    );
    if (!candidateKey) continue;

    if (seenKeys.has(candidateKey)) {
      console.warn(
        `Migration notice: duplicate DM canonical key detected for ${r.conversationId} (matches ${seenKeys.get(candidateKey)}). Skipping directKey assignment to preserve records.`
      );
      continue;
    }

    await sequelize.query(
      `UPDATE comm_conversations SET directKey = :directKey WHERE conversationId = :conversationId`,
      {
        replacements: { directKey: candidateKey, conversationId: r.conversationId },
        type: QueryTypes.UPDATE,
      }
    );
    seenKeys.set(candidateKey, r.conversationId);
  }
}

export async function ensureCommunicationSchema(sequelize: Sequelize): Promise<void> {
  if (activeMigration) {
    return activeMigration;
  }

  activeMigration = (async () => {
    await ensureColumnsForTable(sequelize, 'comm_conversations', {
      organizationId: { type: DataTypes.STRING, allowNull: false, defaultValue: 'org_default' },
      type: { type: DataTypes.STRING, allowNull: false, defaultValue: 'dm' },
      title: { type: DataTypes.STRING, allowNull: true },
      participantIds: { type: DataTypes.TEXT, allowNull: true },
      lastMessageId: { type: DataTypes.STRING, allowNull: true },
      lastMessageText: { type: DataTypes.TEXT, allowNull: true },
      lastMessageAt: { type: DataTypes.DATE, allowNull: true },
      lastSenderId: { type: DataTypes.STRING, allowNull: true },
      lastSenderName: { type: DataTypes.STRING, allowNull: true },
      lastMessageStatus: { type: DataTypes.STRING, allowNull: true, defaultValue: 'sent' },
      unreadCounts: { type: DataTypes.TEXT, allowNull: true },
      unreadRevision: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      readPositions: { type: DataTypes.TEXT, allowNull: true },
      directKey: { type: DataTypes.STRING, allowNull: true },
      mutedBy: { type: DataTypes.TEXT, allowNull: true },
      archivedBy: { type: DataTypes.TEXT, allowNull: true },
      pinnedBy: { type: DataTypes.TEXT, allowNull: true },
    });

    await ensureColumnsForTable(sequelize, 'comm_messages', {
      clientTempId: { type: DataTypes.STRING, allowNull: true },
      organizationId: { type: DataTypes.STRING, allowNull: false, defaultValue: 'org_default' },
      conversationType: { type: DataTypes.STRING, allowNull: false, defaultValue: 'dm' },
      senderPhoto: { type: DataTypes.TEXT, allowNull: true },
      senderRole: { type: DataTypes.STRING, allowNull: true },
      recipientId: { type: DataTypes.STRING, allowNull: true },
      participantIds: { type: DataTypes.TEXT, allowNull: true },
      messageType: { type: DataTypes.STRING, allowNull: false, defaultValue: 'text' },
      fileUrl: { type: DataTypes.TEXT, allowNull: true },
      fileName: { type: DataTypes.STRING, allowNull: true },
      fileType: { type: DataTypes.STRING, allowNull: true },
      fileSize: { type: DataTypes.INTEGER, allowNull: true },
      replyTo: { type: DataTypes.TEXT, allowNull: true },
      forwardedFrom: { type: DataTypes.TEXT, allowNull: true },
      status: { type: DataTypes.STRING, allowNull: false, defaultValue: 'sent' },
      sentAt: { type: DataTypes.DATE, allowNull: true },
      deliveredAt: { type: DataTypes.DATE, allowNull: true },
      readAt: { type: DataTypes.DATE, allowNull: true },
      deliveredTo: { type: DataTypes.TEXT, allowNull: true },
      readBy: { type: DataTypes.TEXT, allowNull: true },
      reactions: { type: DataTypes.TEXT, allowNull: true },
      isEdited: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      editedAt: { type: DataTypes.DATE, allowNull: true },
      isDeleted: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      deletedAt: { type: DataTypes.DATE, allowNull: true },
      deletedFor: { type: DataTypes.TEXT, allowNull: true },
      isPinned: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      pinnedBy: { type: DataTypes.STRING, allowNull: true },
      starredBy: { type: DataTypes.TEXT, allowNull: true },
    });

    await ensureColumnsForTable(sequelize, 'user_presence', {
      sqlUserId: { type: DataTypes.INTEGER, allowNull: true },
      organizationId: { type: DataTypes.STRING, allowNull: false, defaultValue: 'org_default' },
      isOnline: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      status: { type: DataTypes.STRING, allowNull: false, defaultValue: 'offline' },
      lastSeen: { type: DataTypes.DATE, allowNull: true },
      lastHeartbeatAt: { type: DataTypes.DATE, allowNull: true },
    });

    await backfillDirectKeysSafely(sequelize);
  })();

  try {
    await activeMigration;
  } finally {
    activeMigration = null;
  }
}
