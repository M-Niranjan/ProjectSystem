import { Router } from 'express';
import { MessageController } from '../controllers/messageController';
import { authenticateToken } from '../middleware/auth';
import { resolveOrganization, requireOrganization } from '../middleware/orgContext';

const router = Router();

router.use(authenticateToken);
router.use(resolveOrganization);
router.use(requireOrganization);

router.get('/presence', MessageController.getPresenceList);
router.get('/conversations', MessageController.getConversations);
router.get('/conversation/:contactId', MessageController.getConversation);
router.get('/conversations/:conversationId/messages', MessageController.getConversationMessages);
router.post('/conversations/:conversationId/read', MessageController.markConversationRead);
router.post('/conversations/:conversationId/mute', MessageController.toggleMuteConversation);
router.post('/conversations/:conversationId/archive', MessageController.toggleArchiveConversation);
router.post('/conversations/:conversationId/pin', MessageController.togglePinConversation);
router.post('/conversations/:conversationId/unread', MessageController.markConversationUnread);
router.post('/conversations/:conversationId/clear', MessageController.clearChat);

router.post('/send', MessageController.sendCommMessage);
router.post('/delivered', MessageController.markMessagesDelivered);
router.get('/:id/info', MessageController.getMessageInfo);
router.put('/:id/edit', MessageController.editCommMessage);
router.delete('/:id', MessageController.deleteCommMessage);
router.post('/:id/react', MessageController.toggleReaction);
router.post('/:id/pin', MessageController.togglePinMessage);
router.post('/:id/star', MessageController.toggleStarMessage);

router.post('/', MessageController.sendMessage);
router.get('/unread', MessageController.getUnread);

export default router;
