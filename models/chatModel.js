const connection = require('./connection');

const saveMessage = async (room, nickName, ciphertext, iv, time) => {
  const db = await connection();

  const newMessage = await db.collection('Chat')
    .insertOne({ room, nickName, ciphertext, iv, time, createdAt: new Date() });
  return newMessage;
};

const getMessages = async (room, { limit = 30, before = null } = {}) => {
  const db = await connection();
  const query = { room };
  if (before) query.createdAt = { $lt: before };
  const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 30, 1), 200);
  return db.collection('Chat').find(query).sort({ createdAt: -1 }).limit(safeLimit).toArray();
};

const deleteMessagesBefore = async (room, before) => {
  const db = await connection();
  return db.collection('Chat').deleteMany({ room, createdAt: { $lt: before } });
};

const deleteMessages = async (room) => {
  const db = await connection();
  return db.collection('Chat').deleteMany({ room });
};

module.exports = {
  saveMessage,
  getMessages,
  deleteMessages,
  deleteMessagesBefore,
};