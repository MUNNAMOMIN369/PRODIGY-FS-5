// server/index.js
require('dotenv').config();
const express = require('express');
const http = require('http');
const mongoose = require('mongoose');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const { Server } = require('socket.io');
const sanitize = require('sanitize-filename'); // small helper (we'll implement fallback)

const app = express();
const server = http.createServer(app);

// ---------- Socket.io setup (unchanged) ----------
const io = new Server(server, {
  cors: { origin: process.env.CLIENT_ORIGIN || 'http://localhost:3000', methods: ['GET', 'POST'] }
});

const onlineUsers = new Map();
io.on('connection', (socket) => {
  const userId = socket.handshake.query?.userId;
  if (userId) {
    const arr = onlineUsers.get(userId) || [];
    onlineUsers.set(userId, [...arr, socket.id]);
  }

  socket.on('send_message', (payload) => {
    const { receiverId } = payload;
    if (receiverId && onlineUsers.has(receiverId)) {
      for (const sid of onlineUsers.get(receiverId)) {
        io.to(sid).emit('message', payload);
      }
    }
  });

  socket.on('disconnect', () => {
    for (const [uid, arr] of onlineUsers.entries()) {
      const filtered = arr.filter(id => id !== socket.id);
      if (filtered.length === 0) onlineUsers.delete(uid);
      else onlineUsers.set(uid, filtered);
    }
  });
});

function sendNotification(userId, notification) {
  const sockets = onlineUsers.get(userId);
  if (!sockets) return;
  for (const sid of sockets) io.to(sid).emit('notification', notification);
}

// ---------- Middleware ----------
app.use(cors({ origin: process.env.CLIENT_ORIGIN || 'http://localhost:3000' }));
app.use(express.json({ limit: '5mb' }));
app.use(morgan('dev'));

// rate limiter
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 300 });
app.use(limiter);

// serve uploads and public folder
const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });

// serve a small public folder for default-avatar or other server assets
const publicDir = path.join(__dirname, 'public');
if (!fs.existsSync(publicDir)) fs.mkdirSync(publicDir, { recursive: true });

// ensure a default-avatar exists inside server/public/default-avatar.png if you want server to serve it
app.use('/uploads', express.static(uploadsDir));
app.use(express.static(publicDir)); // so GET /default-avatar.png works if present

// ---------- Multer (with filename sanitization and size limits) ----------
const storage = multer.diskStorage({
  destination: (_, __, cb) => cb(null, uploadsDir),
  filename: (_, file, cb) => {
    // sanitize filename and prefix with timestamp
    const safe = sanitize(file.originalname) || 'upload';
    cb(null, `${Date.now()}-${safe}`);
  }
});
const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 } // 10MB max
});

// ---------- Mongoose & Schemas ----------
const MONGO = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/socialdb';
mongoose.connect(MONGO, { useNewUrlParser: true, useUnifiedTopology: true })
  .then(() => console.log('MongoDB Connected'))
  .catch(err => console.error('Mongo connect error:', err.message));

const { Schema } = mongoose;

const UserSchema = new Schema({
  username: { type: String, required: true, unique: true, index: true },
  displayName: String,
  avatar: String,
  bio: String,
  followers: [{ type: Schema.Types.ObjectId, ref: 'User' }],
  following: [{ type: Schema.Types.ObjectId, ref: 'User' }],
  savedPosts: [{ type: Schema.Types.ObjectId, ref: 'Post' }],
  createdAt: { type: Date, default: Date.now }
});
const User = mongoose.model('User', UserSchema);

const CommentSchema = new Schema({
  text: String,
  author: { type: Schema.Types.ObjectId, ref: 'User' },
  createdAt: { type: Date, default: Date.now }
});

const PostSchema = new Schema({
  content: String,
  media: String,
  mediaType: String,
  author: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  likes: [{ type: Schema.Types.ObjectId, ref: 'User' }],
  comments: [CommentSchema],
  createdAt: { type: Date, default: Date.now },
  updatedAt: Date,
  privacy: { type: String, enum: ['public', 'friends', 'private'], default: 'public' }
});
PostSchema.index({ content: 'text' });
const Post = mongoose.model('Post', PostSchema);

const StorySchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User' },
  media: String,
  mediaType: String,
  createdAt: { type: Date, default: Date.now },
  expiresAt: Date
});
const Story = mongoose.model('Story', StorySchema);

const ReelSchema = new Schema({
  author: { type: Schema.Types.ObjectId, ref: 'User' },
  media: String,
  caption: String,
  createdAt: { type: Date, default: Date.now }
});
const Reel = mongoose.model('Reel', ReelSchema);

const ConversationSchema = new Schema({
  participants: [{ type: Schema.Types.ObjectId, ref: 'User' }],
  updatedAt: Date
});
const Conversation = mongoose.model('Conversation', ConversationSchema);

const MessageSchema = new Schema({
  conversation: { type: Schema.Types.ObjectId, ref: 'Conversation' },
  sender: { type: Schema.Types.ObjectId, ref: 'User' },
  text: String,
  createdAt: { type: Date, default: Date.now }
});
const Message = mongoose.model('Message', MessageSchema);

// ---------- Async wrapper ----------
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// ---------- ROUTES ----------

// Health
app.get('/api/health', (_, res) => res.json({ ok: true }));

// Create profile
app.post('/api/users', upload.single('avatar'), wrap(async (req, res) => {
  const { username, displayName, bio } = req.body;
  if (!username) return res.status(400).json({ error: 'username required' });

  const existing = await User.findOne({ username });
  if (existing) return res.status(400).json({ error: 'username taken' });

  const avatar = req.file ? `/uploads/${req.file.filename}` : (req.body.avatar || `/default-avatar.png`);
  const user = new User({ username, displayName: displayName || username, avatar, bio });
  await user.save();
  res.json(user);
}));

// Get user by username
app.get('/api/users/:username', wrap(async (req, res) => {
  const user = await User.findOne({ username: req.params.username }).lean();
  if (!user) return res.status(404).json({ error: 'User not found' });
  user.followersCount = user.followers?.length || 0;
  user.followingCount = user.following?.length || 0;
  res.json(user);
}));

// Follow/unfollow + helpers (unchanged logic)...
app.get('/api/users/:id/isFollowing', wrap(async (req, res) => {
  const profileId = req.params.id;
  const userId = req.query.userId;
  if (!userId) return res.json({ following: false });
  const user = await User.findById(profileId);
  if (!user) return res.status(404).json({ following: false });
  const following = user.followers.some(f => f.toString() === userId.toString());
  res.json({ following });
}));

app.post('/api/users/:id/follow', wrap(async (req, res) => {
  const profileId = req.params.id;
  const { userId } = req.body;
  if (!userId) return res.status(400).json({ error: 'userId required' });
  if (profileId === userId) return res.status(400).json({ error: "can't follow yourself" });

  const [profile, user] = await Promise.all([User.findById(profileId), User.findById(userId)]);
  if (!profile || !user) return res.status(404).json({ error: 'user not found' });

  if (!profile.followers.includes(userId)) profile.followers.push(userId);
  if (!user.following.includes(profileId)) user.following.push(profileId);
  await profile.save();
  await user.save();

  sendNotification(profileId.toString(), { type: 'follow', from: userId, text: `${user.username} followed you.` });
  res.json({ ok: true });
}));

app.post('/api/users/:id/unfollow', wrap(async (req, res) => {
  const profileId = req.params.id;
  const { userId } = req.body;
  const [profile, user] = await Promise.all([User.findById(profileId), User.findById(userId)]);
  if (!profile || !user) return res.status(404).json({ error: 'user not found' });

  profile.followers = profile.followers.filter(f => f.toString() !== userId.toString());
  user.following = user.following.filter(f => f.toString() !== profileId.toString());
  await profile.save();
  await user.save();
  res.json({ ok: true });
}));

// Get saved posts for a user
app.get('/api/users/:id/saved', wrap(async (req, res) => {
  const user = await User.findById(req.params.id).populate('savedPosts');
  res.json((user?.savedPosts || []).map(p => p._id.toString()));
}));

// Create Post
app.post('/api/posts', upload.single('media'), wrap(async (req, res) => {
  const { content, authorId } = req.body;
  if (!authorId) return res.status(400).json({ error: 'authorId required' });

  const media = req.file ? `/uploads/${req.file.filename}` : null;
  const mediaType = req.file ? (req.file.mimetype.startsWith('image') ? 'image' : 'video') : null;

  const post = new Post({ content, media, mediaType, author: authorId });
  await post.save();
  const populated = await Post.findById(post._id).populate('author', 'username displayName avatar');
  res.json(populated);
}));

// Get all posts
app.get('/api/posts', wrap(async (req, res) => {
  const posts = await Post.find()
    .populate('author', 'username displayName avatar')
    .populate('comments.author', 'username displayName avatar')
    .sort({ createdAt: -1 })
    .lean();
  res.json(posts);
}));

// Edit post
app.put('/api/posts/:id', wrap(async (req, res) => {
  const post = await Post.findById(req.params.id);
  if (!post) return res.status(404).json({ error: 'Post not found' });

  const { content, userId } = req.body;
  if (post.author.toString() !== userId) return res.status(403).json({ error: 'Not authorized' });

  post.content = content ?? post.content;
  post.updatedAt = new Date();
  await post.save();
  const populated = await Post.findById(post._id).populate('author', 'username displayName avatar');
  res.json(populated);
}));

// Delete post (allow header 'userid' OR body userId)
app.delete('/api/posts/:id', wrap(async (req, res) => {
  const post = await Post.findById(req.params.id);
  if (!post) return res.status(404).json({ error: 'Post not found' });

  const userId = req.headers.userid || req.body.userId || req.query.userId;
  if (!userId) return res.status(400).json({ error: 'user id required (send header userid or body.userId)' });

  if (post.author.toString() !== userId) return res.status(403).json({ error: 'Not authorized' });

  // delete file from disk if present (best-effort)
  if (post.media && post.media.startsWith('/uploads/')) {
    const f = path.join(__dirname, post.media);
    fs.unlink(f, (err) => { /* ignore errors */ });
  }

  await Post.findByIdAndDelete(req.params.id);
  res.json({ ok: true, message: 'Post deleted' });
}));

// Like (toggle) and return populated post
app.post('/api/posts/:id/like', wrap(async (req, res) => {
  const { userId } = req.body;
  if (!userId) return res.status(400).json({ error: 'userId required' });
  const post = await Post.findById(req.params.id);
  if (!post) return res.status(404).json({ error: 'Post not found' });

  const liked = post.likes.some(l => l.toString() === userId.toString());
  if (liked) {
    post.likes = post.likes.filter(l => l.toString() !== userId.toString());
  } else {
    post.likes.push(userId);
    sendNotification(post.author.toString(), { type: 'like', from: userId, postId: post._id, text: 'liked your post' });
  }
  await post.save();
  const populated = await Post.findById(post._id).populate('author', 'username displayName avatar').populate('comments.author', 'username displayName avatar');
  res.json(populated);
}));

// Save / unsave
app.post('/api/posts/:id/save', wrap(async (req, res) => {
  const { userId } = req.body;
  if (!userId) return res.status(400).json({ error: 'userId required' });
  const user = await User.findById(userId);
  if (!user) return res.status(404).json({ error: 'User not found' });
  if (!user.savedPosts.some(p => p.toString() === req.params.id)) {
    user.savedPosts.push(req.params.id);
    await user.save();
  }
  res.json({ ok: true });
}));
app.post('/api/posts/:id/unsave', wrap(async (req, res) => {
  const { userId } = req.body;
  const user = await User.findById(userId);
  if (!user) return res.status(404).json({ error: 'User not found' });
  user.savedPosts = user.savedPosts.filter(p => p.toString() !== req.params.id);
  await user.save();
  res.json({ ok: true });
}));

// Comment
app.post('/api/posts/:id/comment', wrap(async (req, res) => {
  const { text, userId } = req.body;
  if (!userId || !text) return res.status(400).json({ error: 'userId & text required' });
  const post = await Post.findById(req.params.id);
  if (!post) return res.status(404).json({ error: 'Post not found' });
  post.comments.push({ text, author: userId, createdAt: new Date() });
  await post.save();

  sendNotification(post.author.toString(), { type: 'comment', from: userId, postId: post._id, text: 'commented on your post' });

  const populated = await Post.findById(post._id).populate('author', 'username displayName avatar').populate('comments.author', 'username displayName avatar');
  res.json(populated);
}));

// Stories
app.post('/api/stories', upload.single('media'), wrap(async (req, res) => {
  const { userId } = req.body;
  if (!userId || !req.file) return res.status(400).json({ error: 'userId & media required' });
  const mediaPath = `/uploads/${req.file.filename}`;
  const mediaType = req.file.mimetype.startsWith('image') ? 'image' : 'video';
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const story = new Story({ user: userId, media: mediaPath, mediaType, expiresAt });
  await story.save();
  res.json(story);
}));

app.get('/api/stories', wrap(async (req, res) => {
  const now = new Date();
  await Story.deleteMany({ expiresAt: { $lt: now } });
  const stories = await Story.find({ expiresAt: { $gt: now } }).populate('user', 'username avatar displayName').sort({ createdAt: -1 });
  res.json(stories.map(s => ({
    _id: s._id,
    userId: s.user._id,
    userName: s.user.username,
    userAvatar: s.user.avatar,
    media: s.media,
    mediaType: s.mediaType,
    createdAt: s.createdAt,
    expiresAt: s.expiresAt
  })));
}));

// Reels (basic)
app.post('/api/reels', upload.single('media'), wrap(async (req, res) => {
  if (!req.file || !req.body.authorId) return res.status(400).json({ error: 'media & authorId required' });
  const reel = new Reel({ author: req.body.authorId, media: `/uploads/${req.file.filename}`, caption: req.body.caption });
  await reel.save();
  const populated = await Reel.findById(reel._id).populate('author', 'username displayName avatar');
  res.json(populated);
}));

app.get('/api/reels', wrap(async (req, res) => {
  const reels = await Reel.find().populate('author', 'username displayName avatar').sort({ createdAt: -1 }).limit(50);
  res.json(reels);
}));

// Search
app.get('/api/search', wrap(async (req, res) => {
  const q = (req.query.q || '').trim();
  if (!q) return res.json({ posts: [], users: [] });

  if (q.startsWith('#')) {
    const tag = q.slice(1);
    const posts = await Post.find({ content: { $regex: new RegExp(`#${tag}`, 'i') } }).populate('author', 'username displayName avatar');
    return res.json({ posts, users: [] });
  }

  const posts = await Post.find({ $text: { $search: q } }).populate('author', 'username displayName avatar').limit(50);
  const users = await User.find({ username: { $regex: new RegExp(q, 'i') } }).limit(50);
  res.json({ posts, users });
}));

// Conversations & messages
app.get('/api/conversations/:userId', wrap(async (req, res) => {
  const convs = await Conversation.find({ participants: req.params.userId }).sort({ updatedAt: -1 });
  res.json(convs);
}));
app.get('/api/conversations/:id/messages', wrap(async (req, res) => {
  const msgs = await Message.find({ conversation: req.params.id }).sort({ createdAt: 1 });
  res.json(msgs);
}));
app.post('/api/conversations', wrap(async (req, res) => {
  const { participants } = req.body;
  const conv = new Conversation({ participants, updatedAt: new Date() });
  await conv.save();
  res.json(conv);
}));
app.post('/api/conversations/:id/messages', wrap(async (req, res) => {
  const { sender, text } = req.body;
  const msg = new Message({ conversation: req.params.id, sender, text });
  await msg.save();
  await Conversation.findByIdAndUpdate(req.params.id, { updatedAt: new Date() });
  const conv = await Conversation.findById(req.params.id);
  conv.participants.forEach(uid => {
    sendNotification(uid.toString(), { type: 'message', conversationId: req.params.id, text });
  });
  res.json(msg);
}));

// ---------- Error handler ----------
app.use((err, req, res, next) => {
  console.error('Server error:', err && err.stack ? err.stack : err);
  res.status(500).json({ error: err.message || 'Server error' });
});

// ---------- Start server ----------
const PORT = process.env.PORT || 5000;
server.listen(PORT, () => console.log(`Server running at http://localhost:${PORT}`));
