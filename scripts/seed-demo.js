import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const storage = path.join(root, 'storage');
const dbFile = path.join(storage, 'db.json');
const force = process.argv.includes('--force');
const announcement = '雪落无声，认真生活的你值得被看见。欢迎来到宅萌飘雪的小屋，今天也要好好打卡呀。';

await fsp.mkdir(storage, { recursive: true });
let existing = null;
try { existing = JSON.parse(await fsp.readFile(dbFile, 'utf8')); } catch { /* new file */ }
if (existing && (existing.users?.length || existing.checkins?.length) && !force) {
  console.log('数据文件里已经有内容。若要重建演示数据，请运行：npm run reset:data 后再执行 npm run seed:demo');
  process.exit(0);
}

const now = Date.now();
const hoursAgo = (h) => new Date(now - h * 3600_000).toISOString();
const daysAgo = (d, extra = 0) => hoursAgo(d * 24 + extra);

function hash(password, salt) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (error, key) => error ? reject(error) : resolve(key.toString('hex')));
  });
}

const defs = [
  { id: 'demo-bunny', nickname: '雪团子', avatar: '/demo/avatar-bunny.svg' },
  { id: 'demo-bear', nickname: '栗子同学', avatar: '/demo/avatar-bear.svg' },
  { id: 'demo-fox', nickname: '晚风小柚', avatar: '/demo/avatar-fox.svg' },
  { id: 'demo-cat', nickname: '桃桃乌龙', avatar: '/demo/avatar-cat.svg' },
  { id: 'demo-sheep', nickname: '一只眠羊', avatar: '/demo/avatar-sheep.svg' },
];

const users = [];
for (const item of defs) {
  const salt = crypto.randomBytes(16).toString('hex');
  users.push({
    ...item,
    nicknameKey: item.nickname.toLocaleLowerCase('zh-CN'),
    passwordSalt: salt,
    passwordHash: await hash('demo123456', salt),
    createdAt: daysAgo(38),
    lastLoginAt: daysAgo(0, 2),
  });
}

const byName = Object.fromEntries(users.map((user) => [user.nickname, user]));

const posts = [
  { user: '雪团子', title: '今日份图书馆打卡', mood: 'study', image: '/demo/study-desk.svg', content: '终于把拖了三天的第三章整理完了。窗外在下雪，桌边这盏小灯刚刚好，今天也算没有辜负。', at: daysAgo(0, 2) },
  { user: '栗子同学', title: '冬天就要吃草莓蛋糕', mood: 'food', image: '/demo/strawberry-cake.svg', content: '路过街角的面包店，没忍住买了一块。奶油很轻，草莓有一点点酸，是冬天最刚刚好的味道。', at: daysAgo(0, 5) },
  { user: '桃桃乌龙', title: '窗外下雪，猫在窗边睡着了', mood: 'life', image: '/demo/snowy-window-cat.svg', content: '今天没有出门，给自己泡了茶，把没看完的书翻完了。小猫在窗边睡了一整个下午。', at: daysAgo(0, 8) },
  { user: '晚风小柚', title: '新到了手柄，今晚是游戏夜', mood: 'game', image: '/demo/cozy-gaming.svg', content: '把房间灯光调暗，耳机戴好，今晚谁也别想叫我出门。', at: daysAgo(1, 3) },
  { user: '雪团子', title: '期末复习进度 68%', mood: 'study', image: '/demo/study-notes.svg', content: '把知识点做成了思维导图，终于开始有一点“都连起来了”的感觉。明天继续。', at: daysAgo(1, 7) },
  { user: '一只眠羊', title: '自制热可可，暖手也暖心', mood: 'food', image: '/demo/hot-cocoa.svg', content: '牛奶、可可粉和一点点肉桂，棉花糖放得有点多，但是好幸福。', at: daysAgo(2, 4) },
  { user: '栗子同学', title: '把笔记整理成了小卡片', mood: 'study', image: '/demo/study-notes.svg', content: '今天没有学很多新东西，但把之前的错题都过了一遍。慢一点也算在前进吧。', at: daysAgo(2, 9) },
  { user: '晚风小柚', title: '通关啦！隐藏结局太温柔了', mood: 'game', image: '/demo/cozy-gaming.svg', content: '打了两个周末终于通关，最后那段音乐响起来的时候，突然有点舍不得结束。', at: daysAgo(3, 6) },
  { user: '雪团子', title: '给自己留了一个没有计划的下午', mood: 'life', image: '/demo/snowy-window-cat.svg', content: '阳光落在桌角，什么也没做，就只是安静地坐了一会儿。原来休息也不需要理由。', at: daysAgo(4, 5) },
  { user: '栗子同学', title: '今天的下午茶是草莓塔', mood: 'food', image: '/demo/strawberry-cake.svg', content: '和朋友约在常去的小店，聊了很多近况。生活里这样的下午，多一点就好了。', at: daysAgo(5, 2) },
  { user: '雪团子', title: '早起看到了今年的第一场雪', mood: 'life', image: '/demo/snowy-window-cat.svg', content: '拉开窗帘的时候整个城市都安静了。拍了照片，也把这一刻认真记下来。', at: daysAgo(7, 1) },
];

const checkins = posts.map((post, index) => ({
  id: `demo-post-${index + 1}`,
  userId: byName[post.user].id,
  title: post.title,
  content: post.content,
  mood: post.mood,
  image: post.image,
  likes: users.slice(0, (index % 5) + 1).map((user) => user.id),
  likeCount: (index % 5) + 1,
  views: 18 + index * 7,
  viewedBy: users.slice(0, index % 4).map((user) => user.id),
  createdAt: post.at,
}));

const rawComments = [
  { post: 1, user: '栗子同学', content: '第三章真的很难！你已经很棒啦。', at: daysAgo(0, 1) },
  { post: 1, user: '晚风小柚', content: '这盏灯好有氛围感，学习都变温柔了。', at: daysAgo(0, 1) },
  { post: 2, user: '桃桃乌龙', content: '看饿了，明天也去买一块。', at: daysAgo(0, 4) },
  { post: 3, user: '一只眠羊', content: '猫猫今天也太幸福了吧。', at: daysAgo(0, 7) },
  { post: 3, user: '雪团子', content: '这样的下午好治愈。', at: daysAgo(0, 6) },
  { post: 4, user: '栗子同学', content: '游戏夜快乐！记得中间起来走走。', at: daysAgo(1, 2) },
  { post: 5, user: '桃桃乌龙', content: '68% 也是进度，慢慢来就好。', at: daysAgo(1, 5) },
  { post: 8, user: '雪团子', content: '恭喜通关！好游戏结束的时候真的会空落落。', at: daysAgo(3, 4) },
];
const comments = rawComments.map((comment, index) => ({
  id: `demo-comment-${index + 1}`,
  checkinId: `demo-post-${comment.post}`,
  userId: byName[comment.user].id,
  content: comment.content,
  createdAt: comment.at,
}));

const db = {
  meta: { version: 1, createdAt: new Date().toISOString(), demo: true },
  settings: { announcement, updatedAt: new Date().toISOString() },
  users,
  checkins,
  comments,
};

await fsp.writeFile(dbFile, JSON.stringify(db, null, 2), 'utf8');
console.log(`演示数据已写入：${users.length} 位成员，${checkins.length} 条打卡，${comments.length} 条评论`);
console.log('演示账号密码统一为：demo123456');
