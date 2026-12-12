const PopupConfig = require('../models/PopupConfig');

const KINDS = ['game-launch', 'season-result'];
const DEFAULTS = { kind: 'game-launch', isActive: true, startAt: null, endAt: null, postId: '' };

// Decide on the server so a wrong device clock cannot show or hide the popup
const computeStatus = (cfg, now = new Date()) => {
  if (!cfg.isActive) return 'disabled';
  if (cfg.startAt && now < cfg.startAt) return 'scheduled';
  if (cfg.endAt && now > cfg.endAt) return 'expired';
  return 'live';
};

const serialize = (doc) => {
  const cfg = doc
    ? { kind: doc.kind || 'game-launch', isActive: doc.isActive, startAt: doc.startAt, endAt: doc.endAt, postId: doc.postId || '' }
    : DEFAULTS;
  const status = computeStatus(cfg);
  return { ...cfg, status, visible: status === 'live' };
};

// Accept a bare ObjectId or a pasted link such as https://site/news?post=<id>
const extractPostId = (value) => {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const match = raw.match(/[a-f0-9]{24}/i);
  return match ? match[0].toLowerCase() : null;
};

const parseDate = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d;
};

const popupConfigController = {
  // GET /api/popup-config  (public)
  get: async (req, res) => {
    try {
      const doc = await PopupConfig.findOne().sort({ createdAt: -1 });
      res.status(200).json({ success: true, data: serialize(doc) });
    } catch (error) {
      console.error('Get popup config error:', error);
      res.status(500).json({ message: 'Lỗi server khi lấy cấu hình popup' });
    }
  },

  // PUT / PATCH /api/popup-config  (admin)
  update: async (req, res) => {
    try {
      if (!req.user || req.user.role !== 'admin') {
        return res.status(403).json({ message: 'Chỉ Admin mới có quyền cập nhật popup' });
      }

      const { kind, isActive, startAt, endAt, postId } = req.body || {};

      let doc = await PopupConfig.findOne().sort({ createdAt: -1 });
      if (!doc) doc = new PopupConfig(DEFAULTS);

      const hasStart = Object.prototype.hasOwnProperty.call(req.body || {}, 'startAt');
      const hasEnd = Object.prototype.hasOwnProperty.call(req.body || {}, 'endAt');
      const hasPostId = Object.prototype.hasOwnProperty.call(req.body || {}, 'postId');

      const nextStart = hasStart ? parseDate(startAt) : doc.startAt;
      const nextEnd = hasEnd ? parseDate(endAt) : doc.endAt;

      if (nextStart === undefined || nextEnd === undefined) {
        return res.status(400).json({ message: 'Thời gian không hợp lệ' });
      }
      if ((hasStart || hasEnd) && nextStart && nextEnd && nextEnd <= nextStart) {
        return res.status(400).json({ message: 'Thời gian kết thúc phải sau thời gian bắt đầu' });
      }

      if (hasPostId) {
        const id = extractPostId(postId);
        if (id === null) {
          return res.status(400).json({ message: 'ID bài viết không hợp lệ (cần 24 ký tự hex hoặc link ?post=...)' });
        }
        doc.postId = id;
      }

      if (kind !== undefined) {
        if (!KINDS.includes(kind)) return res.status(400).json({ message: 'Loại popup không hợp lệ' });
        doc.kind = kind;
      }
      if (isActive !== undefined) {
        doc.isActive = Boolean(isActive);
      }
      if (hasStart) doc.startAt = nextStart;
      if (hasEnd) doc.endAt = nextEnd;

      await doc.save();

      res.status(200).json({
        success: true,
        data: serialize(doc),
        message: doc.isActive ? 'Đã bật hiển thị popup mở đầu' : 'Đã tắt popup mở đầu'
      });
    } catch (error) {
      console.error('Update popup config error:', error);
      res.status(500).json({ message: 'Lỗi server khi cập nhật cấu hình popup' });
    }
  }
};

// One-time switch for configs saved before popups had a kind: the opening slot now announces the
// game launch, switched on with no time window (the old season window has usually expired).
popupConfigController.migrateToGameLaunch = async () => {
  const r = await PopupConfig.updateMany(
    { kind: { $exists: false } },
    { $set: { kind: 'game-launch', isActive: true, startAt: null, endAt: null } }
  );
  if (r.modifiedCount) console.log(`✅ Opening popup switched to the game launch announcement (${r.modifiedCount})`);
};

module.exports = popupConfigController;
