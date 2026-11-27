# 宅萌飘雪的专属朋友圈

一个「二次元登录页 + 推特式单列朋友圈」的全栈小站。登录后只做一件事：滑动态、看图片、点赞、评论，点右下角加号发布自己的日常。

## 在线地址

- 网站：<https://zhaimeng-520.onrender.com>
- 后台：<https://zhaimeng-520.onrender.com/admin>
- 演示账号：`雪团子` / `demo123456`（也可以自己输入新网名注册）

> 部署在 Render 免费实例上，15 分钟无人访问会休眠，首次打开约需 40 秒；重新部署会把数据恢复成演示内容。
## 本地访问

> 需要 Node.js 20 或以上。

```bash
cd zhaimeng-piaoxue
npm install
npm start
```

- 网站：http://localhost:3000
- 后台：http://localhost:3000/admin

本地已经准备好一套演示动态，登录账号：

- 网名：`雪团子`
- 密码：`demo123456`

也可以直接输入新的网名和 6 位以上密码，系统会自动创建账号。网名不区分大小写，已被使用的网名必须输入正确密码才能登录。

## 页面与功能

### 1. 欢迎弹窗
- 祝你天天开心 → 宅萌飘雪落款 → 点击进入
- 点击进入后播放 `public/audio/snowfall.mp3`，音量 95%，循环播放
- 登录页和朋友圈顶部都有音乐开关

### 2. 二次元登录页
- 使用三张二次元插画组成拼贴主视觉
- 浅粉白配色、花瓣动效、玻璃质感登录卡片
- 网名 + 密码直接登录/注册
- 登录页顶部公告由后台实时修改
- 图片文件在 `public/assets/login-*.jpg`，以后可以直接替换

### 3. 推特式朋友圈
- 登录后直接进入单列动态流，只上下滑动看帖
- 帖子支持文字、标题、图片、分类标签
- 点击评论图标展开评论区并发表评论
- 点击爱心点赞，带小动画
- 右上角头像进入个人资料，可更换头像、切换音乐、退出登录
- 右下角粉色圆形加号发布动态
- 发布时图片可选，支持 JPG / PNG / WebP，自动压缩上传
- 手机端为 iOS 风格全屏信息流

### 4. 后台
- 地址：`http://localhost:3000/admin`
- 本地默认密码：`Piaoxue@2026`
- 可修改登录页顶部公告，查看成员/动态/评论数量，删除动态和评论

正式部署前请设置自己的后台密码：

```bash
# Windows PowerShell
$env:ADMIN_PASSWORD="换成你的密码"; npm start

# macOS / Linux
ADMIN_PASSWORD="换成你的密码" npm start
```

## 演示数据

```bash
# 重新生成演示数据
npm run seed:demo

# 清空账号、动态、评论和上传图片
npm run reset:data
```

`storage/` 是运行时数据目录，已经被 `.gitignore` 忽略。清空后重新启动服务，就是一个全新的空站。

## 后端接口

| 方法 | 地址 | 说明 |
| --- | --- | --- |
| `GET` | `/api/site` | 公告与站点统计 |
| `POST` | `/api/auth/login` | 登录 / 自动注册 |
| `POST` | `/api/auth/logout` | 退出 |
| `GET` | `/api/me` | 当前用户与统计 |
| `POST` | `/api/me/avatar` | 更换头像 |
| `GET` | `/api/checkins` | 获取朋友圈动态 |
| `POST` | `/api/checkins` | 发布动态（文字和图片均可选，至少填一项） |
| `POST` | `/api/checkins/:id/like` | 点赞 / 取消点赞 |
| `POST` | `/api/checkins/:id/comments` | 评论 |
| `DELETE` | `/api/checkins/:id` | 删除自己的动态 |
| `POST` | `/api/admin/login` | 后台登录 |
| `GET` | `/api/admin/overview` | 后台数据 |
| `PUT` | `/api/admin/settings` | 修改公告 |
| `DELETE` | `/api/admin/checkins/:id` | 后台删除动态 |
| `DELETE` | `/api/admin/comments/:id` | 后台删除评论 |

## 部署

**GitHub Pages 只能托管静态网页，不能运行这个项目的 Node 后端。** 完整功能请部署到 Railway、Render、Fly.io、云服务器或 Docker 主机。

### Render（免费，能跑后端和后台）

仓库里已经带好 `render.yaml`，部署时自动识别：

1. 打开 <https://render.com>，用 GitHub 账号登录。
2. 点 `New` → `Blueprint`，选择仓库 `zhaimeng-520`。
3. 按提示填写环境变量 `ADMIN_PASSWORD`（后台密码，自己定一个）。
4. 点 `Apply`，等待 2～3 分钟首次构建完成。
5. 部署成功后会得到公开地址：
   - 网站：`https://<服务名>.onrender.com`
   - 后台：`https://<服务名>.onrender.com/admin`

注意：Render 免费实例没有持久磁盘，重新部署或长时间无人访问后重启，
数据会回到首次启动自动生成的演示内容。需要长期保存请升级到带磁盘的套餐，
或把 `DATA_DIR` 指向一个持久卷。

### 首次启动的演示数据

线上数据目录为空时，服务会自动写入一套演示动态（5 位成员、11 条打卡、若干评论），
演示账号：`雪团子` / `demo123456`。设置环境变量 `SEED_DEMO=0` 可以关闭这个行为。
### 让数据长期保存（免费 Postgres）

Render 免费实例没有持久磁盘，重新部署会把数据恢复成演示内容。
配置一个免费 Postgres（例如 Neon、Supabase）后，动态、账号和图片都会存进数据库，重新部署也不会丢。

1. 打开 <https://neon.com>，用 GitHub 登录，新建一个免费项目。
2. 在项目的 Connect 面板复制连接串（形如 `postgresql://user:pass@ep-xxx.neon.tech/neondb?sslmode=require`）。
3. 到 Render 服务的 `Environment`，新增环境变量 `DATABASE_URL`，粘贴这个连接串，保存。
4. Render 会自动重新部署；打开 `/api/health`，看到 `"storage": "postgres"` 就说明接上了。

服务启动时会自动建表（`app_state`、`app_secrets`、`uploads`），不需要手动执行 SQL。
数据库连不上时会自动回退到本地文件存储，不会导致站点打不开。
### Docker

```bash
docker build -t zhaimeng-piaoxue .
docker run -d -p 3000:3000 \
  -e ADMIN_PASSWORD="你的后台密码" \
  -v zhaimeng-data:/app/storage \
  --name zhaimeng-piaoxue \
  zhaimeng-piaoxue
```

`storage/` 必须挂载持久化磁盘，否则重新部署会丢失账号、图片、动态与评论。

### 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3000` | 服务端口 |
| `ADMIN_PASSWORD` | `Piaoxue@2026` | 后台密码，部署前务必修改 |
| `DATA_DIR` | `./storage` | 数据、图片与签名密钥目录 |
| `NODE_ENV` | - | 设为 `production` 开启静态缓存 |

## 安全与数据

- 密码使用 `scrypt` 加盐哈希，不保存明文
- 登录态为 HttpOnly、SameSite=Lax、HMAC 签名的 Cookie
- 写接口校验 CSRF 请求头
- 登录、上传、评论都有频率限制
- 图片校验真实文件头和大小，单张最大 5MB
- 用户内容全部以纯文本渲染，避免 XSS
- 数据在 `storage/db.json`，图片在 `storage/uploads/`
- 建议定期备份整个 `storage/` 目录

## 文件结构

```text
server.js                  Express 后端、鉴权、上传与接口
public/index.html          欢迎页、二次元登录页、朋友圈
public/social.css          新界面样式
public/app.js              登录、信息流、点赞、评论、发帖交互
public/js/render.js        动态卡片渲染
public/js/utils.js         API、图片压缩、Toast 等工具
public/admin.html          后台
public/admin.css           后台样式
public/admin.js            后台交互
public/assets/             登录插画与图标
public/audio/snowfall.mp3  背景音乐
storage/                   运行时数据（已忽略）
scripts/                   演示数据与重置脚本
```
