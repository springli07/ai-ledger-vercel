# AI Ledger - Vercel 部署版

智能 AI 记账应用，支持自然语言记账和图片识别。

## 部署到 Vercel

### 前置要求

1. **MongoDB 数据库**: 推荐使用 [MongoDB Atlas](https://www.mongodb.com/atlas) (免费版即可)
2. **Vercel 账户**: 在 [vercel.com](https://vercel.com) 注册

### 部署步骤

#### 1. 准备数据库

1. 登录 MongoDB Atlas
2. 创建一个免费集群
3. 在 Database Access 中添加数据库用户
4. 在 Network Access 中添加 `0.0.0.0/0` (允许所有 IP 访问)
5. 获取连接字符串

#### 2. 部署到 Vercel

**方式一：通过 Vercel CLI**

```bash
# 安装 Vercel CLI
npm i -g vercel

# 登录
vercel login

# 进入项目目录
cd ai-ledger-vercel

# 部署
vercel

# 按照提示设置环境变量
```

**方式二：通过 Vercel 网页**

1. 将项目推送到 GitHub
2. 登录 Vercel Dashboard
3. 点击 "New Project"
4. 导入 GitHub 仓库
5. 配置环境变量（见下方）
6. 点击 Deploy

#### 3. 配置环境变量

在 Vercel 项目设置中添加以下环境变量：

| 变量名 | 说明 | 示例 |
|--------|------|------|
| `MONGO_URI` | MongoDB 连接字符串 | `mongodb+srv://user:pass@cluster.mongodb.net/ai-ledger` |
| `JWT_ACCESS_SECRET` | JWT 访问令牌密钥 | 随机字符串（32位以上）|
| `JWT_REFRESH_SECRET` | JWT 刷新令牌密钥 | 随机字符串（32位以上）|
| `ENCRYPTION_KEY_BASE64` | AES 加密密钥（Base64） | 使用下方命令生成 |

**生成密钥命令：**

```bash
# 生成 JWT 密钥
openssl rand -base64 32

# 生成加密密钥
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

### 本地开发

```bash
# 安装依赖
npm install

# 创建 .env 文件（参考 .env.example）
cp .env.example .env
# 编辑 .env 填入你的配置

# 启动开发服务器
npm run dev
```

### 项目结构

```
ai-ledger-vercel/
├── api/                    # Vercel Serverless Functions (后端)
│   ├── index.ts           # API 入口
│   ├── config/            # 配置
│   ├── models/            # 数据模型
│   ├── plugins/           # Fastify 插件
│   ├── routes/            # API 路由
│   └── utils/             # 工具函数
├── src/                    # 前端源代码
├── public/                 # 静态资源
├── package.json
├── vercel.json            # Vercel 配置
└── vite.config.ts         # Vite 配置
```

### 功能特点

- 自然语言记账（"帮我记一笔午餐 35 元"）
- 图片小票识别
- 智能分类建议
- 支出分析统计
- 多设备同步

### 注意事项

1. **文件上传**: Vercel Serverless Functions 不支持持久化文件存储，图片上传功能在 Vercel 上会有限制。建议使用第三方存储服务（如 AWS S3、Cloudinary 等）
2. **冷启动**: Serverless 函数首次调用可能有 1-2 秒延迟
3. **执行时间**: 默认最大执行时间为 10 秒，可在 vercel.json 中配置更长时间
