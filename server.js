require('dotenv').config();
const express = require('express');
const multer = require('multer');
const axios = require('axios');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const FormData = require('form-data');

const app = express();
const PORT = process.env.PORT || 3000;

// 中间件
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// 确保上传目录存在
const uploadDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

// 配置文件上传
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, uniqueSuffix + '-' + file.originalname);
  }
});

const upload = multer({
  storage: storage,
  limits: { fileSize: 25 * 1024 * 1024 }, // 25MB
  fileFilter: (req, file, cb) => {
    const allowedMimes = /audio\/(wav|mp3|ogg|m4a|flac|aac|webm|mp4|x-matroska)/;
    if (allowedMimes.test(file.mimetype)) {
      return cb(null, true);
    }
    cb(new Error('只支持音频文件格式：wav, mp3, ogg, m4a, flac, aac, webm'));
  }
});

// 语音识别接口
app.post('/api/transcribe', upload.single('audio'), async (req, res) => {
  try {
    // 验证文件
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: '请上传音频文件'
      });
    }

    // 验证API Key
    const apiKey = process.env.ZHIPU_API_KEY;
    if (!apiKey || apiKey === 'your_api_key_here') {
      return res.status(500).json({
        success: false,
        message: '智谱AI API Key未配置，请在.env文件中设置ZHIPU_API_KEY'
      });
    }

    // 调用智谱AI语音识别API
    console.log('上传文件信息:', req.file.originalname, req.file.mimetype, req.file.size);
    const formData = new FormData();
    formData.append('file', fs.createReadStream(req.file.path), {
      filename: 'audio.wav',
      contentType: 'audio/wav'
    });
    formData.append('model', 'glm-asr');

    const response = await axios.post(
      'https://open.bigmodel.cn/api/paas/v4/audio/transcriptions',
      formData,
      {
        headers: {
          'Authorization': `Bearer ${apiKey}`,
          ...formData.getHeaders()
        },
        timeout: 60000
      }
    );

    // 删除临时文件
    fs.unlinkSync(req.file.path);

    // 返回识别结果
    res.json({
      success: true,
      text: response.data.text,
      message: '识别成功'
    });

  } catch (error) {
    // 删除临时文件
    if (req.file && fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }

    console.error('语音识别错误:', error);
    if (error.response && error.response.data) {
      console.error('API 返回错误:', JSON.stringify(error.response.data, null, 2));
    }

    // 友好的错误提示
    let errorMessage = '语音识别失败，请稍后重试';

    if (error.response) {
      // 优先使用 API 返回的具体错误信息
      const apiError = error.response.data?.error?.message;
      if (apiError) {
        if (apiError.includes('余额') || apiError.includes('充值')) {
          errorMessage = '智谱AI账户余额不足，请前往 open.bigmodel.cn 充值';
        } else {
          errorMessage = apiError;
        }
      } else if (error.response.status === 401) {
        errorMessage = 'API Key无效或已过期，请检查配置';
      } else if (error.response.status === 400) {
        errorMessage = '音频文件格式不支持或内容无法识别';
      } else if (error.response.status === 429) {
        errorMessage = '请求过于频繁，请稍后再试';
      } else if (error.response.status >= 500) {
        errorMessage = '智谱AI服务暂时不可用，请稍后重试';
      }
    } else if (error.code === 'ECONNABORTED') {
      errorMessage = '请求超时，请检查网络连接';
    } else if (error.code === 'ENOTFOUND' || error.code === 'ECONNREFUSED') {
      errorMessage = '网络连接失败，请检查网络';
    }

    res.status(500).json({
      success: false,
      message: errorMessage,
      error: error.message
    });
  }
});

// 健康检查接口
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString()
  });
});

// 启动服务器
app.listen(PORT, () => {
  console.log(`服务器运行在 http://localhost:${PORT}`);
});
