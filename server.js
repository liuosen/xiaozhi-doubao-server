const WebSocket = require('ws');
const http = require('http');
const crypto = require('crypto');

const PORT = process.env.PORT || 8080;
const DOUBAO_API_KEY = process.env.DOUBAO_API_KEY || '';
const CHAT_MODEL = process.env.CHAT_MODEL || 'doubao-pro-4k';
const TTS_MODEL = process.env.TTS_MODEL || 'doubao-1-5-thinking-pro-250528';
const TTS_VOICE = process.env.TTS_VOICE || 'female_qingxin';

let clientConnections = new Map();
let sessionCount = 0;

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('Xiaozhi Doubao Server Running\n');
});

const wss = new WebSocket.Server({ server });

wss.on('connection', (ws) => {
  const sessionId = `session_${++sessionCount}`;
  console.log(`[${sessionId}] Client connected`);
  
  clientConnections.set(ws, { sessionId, started: Date.now() });

  ws.on('message', async (message) => {
    try {
      const data = JSON.parse(message.toString());
      const type = data.type;

      if (type === 'hello') {
        await handleHello(ws, data);
      } else if (type === 'stt') {
        await handleStt(ws, data);
      } else if (type === 'goodbye') {
        handleGoodbye(ws, data);
      } else if (type === 'audio') {
        // Forward audio data to ASR service
        // For now, we'll simulate
      }
    } catch (err) {
      console.error(`[${sessionId}] Error:`, err.message);
    }
  });

  ws.on('close', () => {
    console.log(`[${sessionId}] Client disconnected`);
    clientConnections.delete(ws);
  });

  ws.on('error', (err) => {
    console.error(`[${sessionId}] WebSocket error:`, err.message);
  });
});

async function handleHello(ws, data) {
  const sessionId = clientConnections.get(ws)?.sessionId || 'unknown';
  
  const response = {
    type: 'hello',
    version: 3,
    transport: 'udp',
    session_id: sessionId,
    audio_params: {
      sample_rate: 16000,
      frame_duration: 60
    },
    udp: {
      server: '0.0.0.0',
      port: 9000,
      key: '0123456789abcdef0123456789abcdef',
      nonce: '0123456789abcdef0123456789abcdef'
    }
  };
  
  ws.send(JSON.stringify(response));
  console.log(`[${sessionId}] Sent hello response`);
}

async function handleStt(ws, data) {
  const sessionId = clientConnections.get(ws)?.sessionId || 'unknown';
  const text = data.text || '';
  
  console.log(`[${sessionId}] User said: ${text}`);
  
  if (!text) {
    return;
  }

  // Call Doubao LLM
  const llmResponse = await callDoubaoLLM(text);
  console.log(`[${sessionId}] LLM response: ${llmResponse.substring(0, 50)}...`);
  
  // Send TTS start
  ws.send(JSON.stringify({
    type: 'tts',
    state: 'start'
  }));

  // Send sentence start with text
  ws.send(JSON.stringify({
    type: 'tts',
    state: 'sentence_start',
    text: llmResponse
  }));

  // Call TTS and send audio
  const audioBase64 = await callDoubaoTTS(llmResponse);
  if (audioBase64) {
    ws.send(JSON.stringify({
      type: 'tts',
      state: 'audio',
      audio: audioBase64,
      format: 'wav'
    }));
  }

  // Send TTS stop
  ws.send(JSON.stringify({
    type: 'tts',
    state: 'stop'
  }));
}

function handleGoodbye(ws, data) {
  const sessionId = clientConnections.get(ws)?.sessionId || 'unknown';
  console.log(`[${sessionId}] Session ended: ${data.session_id || 'unknown'}`);
}

async function callDoubaoLLM(text) {
  if (!DOUBAO_API_KEY) {
    return '抱歉，API密钥未配置。请设置DOUB AO_API_KEY环境变量。';
  }

  try {
    const response = await fetch('https://ark.cn-beijing.volces.com/api/v3/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer; ${DOUBAO_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: CHAT_MODEL,
        messages: [
          {
            role: 'system',
            content: '你是一个友好、智能的AI助手。请用简洁、口语化的方式回答用户的问题。'
          },
          {
            role: 'user',
            content: text
          }
        ],
        temperature: 0.7,
        max_tokens: 1024
      })
    });

    if (!response.ok) {
      const error = await response.text();
      console.error('LLM API Error:', error);
      return '抱歉，服务暂时不可用。';
    }

    const result = await response.json();
    return result.choices[0].message.content;
  } catch (err) {
    console.error('LLM API Exception:', err.message);
    return '抱歉，出错了，请稍后再试。';
  }
}

async function callDoubaoTTS(text) {
  if (!DOUBAO_API_KEY) {
    return null;
  }

  try {
    const response = await fetch('https://ark.cn-beijing.volces.com/api/v3/audio/tts', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer; ${DOUBAO_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: TTS_MODEL,
        text: text,
        voice_setting: {
          voice_id: TTS_VOICE
        },
        audio_setting: {
          sample_rate: 24000,
          format: 'wav'
        }
      })
    });

    if (!response.ok) {
      const error = await response.text();
      console.error('TTS API Error:', error);
      return null;
    }

    const buffer = await response.arrayBuffer();
    return Buffer.from(buffer).toString('base64');
  } catch (err) {
    console.error('TTS API Exception:', err.message);
    return null;
  }
}

server.listen(PORT, '0.0.0.0', () => {
  console.log('========================================');
  console.log('  小智AI 豆包API服务器');
  console.log('========================================');
  console.log(`端口: ${PORT}`);
  console.log(`聊天模型: ${CHAT_MODEL}`);
  console.log(`TTS模型: ${TTS_MODEL}`);
  console.log(`TTS音色: ${TTS_VOICE}`);
  console.log('========================================');
  
  if (!DOUBAO_API_KEY) {
    console.log('');
    console.log('错误: 请设置 DOUBAO_API_KEY 环境变量');
    console.log('');
    console.log('设置方法:');
    console.log('  Railway/Render: 在项目设置中添加环境变量');
    console.log('  本地运行: DOUBAO_API_KEY=你的密钥 node server.js');
    console.log('');
    console.log('获取API Key:');
    console.log('  1. 访问 https://console.volcengine.com/');
    console.log('  2. 注册/登录火山引擎账号');
    console.log('  3. 进入 ARK -> API Key 管理');
    console.log('  4. 创建或复制 API Key');
    console.log('========================================');
  }
});
