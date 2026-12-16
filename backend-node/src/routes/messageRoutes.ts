import { Router } from 'express';
import { MessageController } from '../controllers/messageController';
import { authenticateToken } from '../middleware/auth';

const router = Router();

router.get('/presence', authenticateToken, MessageController.getPresenceList);
router.get('/conversations', authenticateToken, MessageController.getConversations);
router.get('/conversation/:contactId', authenticateToken, MessageController.getConversation);
router.get('/conversations/:conversationId/messages', authenticateToken, MessageController.getConversationMessages);
router.post('/conversations/:conversationId/read', authenticateToken, MessageController.markConversationRead);
router.post('/conversations/:conversationId/mute', authenticateToken, MessageController.toggleMuteConversation);
router.post('/conversations/:conversationId/archive', authenticateToken, MessageController.toggleArchiveConversation);

router.post('/send', authenticateToken, MessageController.sendCommMessage);
router.post('/delivered', authenticateToken, MessageController.markMessagesDelivered);
router.get('/:id/info', authenticateToken, MessageController.getMessageInfo);
router.put('/:id/edit', authenticateToken, MessageController.editCommMessage);
router.delete('/:id', authenticateToken, MessageController.deleteCommMessage);
router.post('/:id/react', authenticateToken, MessageController.toggleReaction);
router.post('/:id/pin', authenticateToken, MessageController.togglePinMessage);
router.post('/:id/star', authenticateToken, MessageController.toggleStarMessage);

router.post('/', authenticateToken, MessageController.sendMessage);
router.get('/unread', authenticateToken, MessageController.getUnread);

export default router;
