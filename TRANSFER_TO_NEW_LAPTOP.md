# Aura AI Website：新笔记本交接说明

## 当前项目

- 技术栈：React 19 + Vite + TypeScript
- 后端接口：Vercel Serverless Functions，位于 `api/`
- 数据、登录、Storage、Edge Functions：Supabase，位于 `supabase/`
- AI 服务：Gemini、fal.ai、EvoLink
- 支付：Dodo Payments
- 当前分支：`codex/image-generation-models`
- 当前有未提交修改：`pages/Home.tsx`

## 新电脑首次准备

1. 安装 Node.js、Git、VS Code。
2. 安装 Vercel CLI：

   ```powershell
   npm install -g vercel
   ```

3. 进入项目目录并检查版本：

   ```powershell
   node -v
   npm -v
   git status
   git branch --show-current
   ```

4. 检查 `.env.local`。保留项目运行所需变量，但删除旧电脑的 `VERCEL_OIDC_TOKEN`，不要把密钥提交到 GitHub 或发到聊天中。
5. 先尝试构建：

   ```powershell
   npm run build
   ```

   如果依赖缺失且网络可用，再执行：

   ```powershell
   npm ci
   npm run build
   ```

## 完整本地运行

不要只用 `npm run dev` 测试生成接口。完整运行使用：

```powershell
vercel login
vercel link
vercel dev
```

浏览器打开 `http://localhost:3000`。

## 验收顺序

1. 首页打开
2. Google 登录
3. Supabase 用户资料和模板列表
4. 图片生成
5. 视频生成
6. 音频生成
7. Dashboard 历史记录
8. Dodo 测试支付

如果生成接口报配置错误，检查本地服务端变量是否存在：

```text
GEMINI_API_KEY
FAL_KEY
EVOLINK_API_KEY
SUPABASE_SERVICE_ROLE_KEY
VITE_SUPABASE_URL
VITE_SUPABASE_ANON_KEY
```

## 账号

- GitHub：同步代码
- Vercel：本地 Serverless 运行和部署
- Supabase：数据库、登录、Storage、Edge Functions
- Gemini / fal.ai / EvoLink：AI 生成服务
- Dodo Payments：支付测试和产品配置

## 给下一次 Codex/ChatGPT 对话的提示

请先读取本文件，然后检查项目目录、`package.json`、`.env.local` 的变量名（不要输出变量值），确认 `npm run build`，再继续处理用户的开发任务。不要删除或覆盖现有未提交改动。
