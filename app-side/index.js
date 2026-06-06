// =============================================
// T-Rex Reader - Side Service (app-side)
// =============================================

import { MessageBuilder } from '../shared/message-side'

const messageBuilder = new MessageBuilder()

// --- State ---
var chunks = []
var currentChunkIndex = 0
var isSending = false

// --- Cached references (set during onInit) ---
var _storage = null
var _messaging = null

// --- Logging ---
function addLog(msg) {
  console.log('[APP-SIDE] ' + msg)
  if (_storage) {
    try {
      var prev = _storage.getItem('debugLog') || ''
      var d = new Date()
      var h = String(d.getHours()).padStart(2, '0')
      var m = String(d.getMinutes()).padStart(2, '0')
      var s = String(d.getSeconds()).padStart(2, '0')
      var ts = h + ':' + m + ':' + s
      var newLog = '[' + ts + '] [APP-SIDE] ' + msg + '\n' + prev
      _storage.setItem('debugLog', newLog.substring(0, 2000))
    } catch (e) {
      console.log('[APP-SIDE] addLog write error:', e)
    }
  }
}

// --- Settings value parser ---
function getSettingValue(storage, key) {
  var val = storage.getItem(key)
  if (!val) return ''
  var strVal = String(val)
  if (strVal.charAt(0) === '{' && strVal.charAt(strVal.length - 1) === '}') {
    try {
      var parsed = JSON.parse(strVal)
      if (parsed && typeof parsed === 'object' && 'value' in parsed) {
        return parsed.value != null ? String(parsed.value) : ''
      }
    } catch (e) {}
  }
  return strVal
}

// --- Text chunker ---
function chunkText(text, size) {
  size = size || 1000
  var result = []
  var offset = 0
  while (offset < text.length) {
    result.push(text.substring(offset, offset + size))
    offset += size
  }
  return result
}

// --- Send helper using MessageBuilder ---
function trySend(payloadObject) {
  try {
    addLog('Enviando via MessageBuilder: ' + payloadObject.type)
    messageBuilder.call(payloadObject)
    return true
  } catch (e) {
    addLog('Erro no messageBuilder.call: ' + e.message)
    return false
  }
}

// --- Transfer logic ---
function startTransfer() {
  if (!_storage) {
    addLog('ERRO: storage indisponivel para transferencia')
    return
  }

  var text = getSettingValue(_storage, 'textContent')
  if (!text || text.trim() === '') {
    addLog('Aviso: Nenhum texto para enviar.')
    _storage.setItem('status', 'Erro: Nenhum texto para enviar.')
    return
  }

  addLog('Iniciando envio. Tamanho: ' + text.length + ' caracteres.')
  _storage.setItem('status', 'Enviando...')

  chunks = chunkText(text, 1000)
  currentChunkIndex = 0
  isSending = true

  addLog('Texto dividido em ' + chunks.length + ' partes.')

  if (!_messaging || !_messaging.peerSocket) {
    addLog('ERRO: messaging ou peerSocket indisponivel')
    _storage.setItem('status', 'Erro: Canal de comunicação não disponível.')
    isSending = false
    return
  }

  var readyState = _messaging.peerSocket.readyState
  addLog('peerSocket readyState: ' + readyState)

  if (readyState !== 1) { // 1 means OPEN
    addLog('AVISO: peerSocket nao esta OPEN (readyState=' + readyState + ')')
    _storage.setItem('status', 'Erro: Relógio desconectado. Abra o app no relógio e tente novamente.')
    isSending = false
    return
  }

  var startMsg = { type: 'START', total: chunks.length }
  var sent = trySend(startMsg)

  if (sent) {
    addLog('START enviado. Enviando parte 1...')
    sendNextChunk()
  } else {
    addLog('Falha ao enviar START.')
    _storage.setItem('status', 'Erro: Falha ao enviar. Abra o app no relógio e tente novamente.')
    isSending = false
  }
}

function sendNextChunk() {
  if (!isSending) return

  if (currentChunkIndex < chunks.length) {
    var chunk = chunks[currentChunkIndex]
    addLog('Enviando parte ' + (currentChunkIndex + 1) + '/' + chunks.length + ' (' + chunk.length + ' chars)')

    var payload = {
      type: 'CHUNK',
      index: currentChunkIndex,
      total: chunks.length,
      content: chunk
    }

    var sent = trySend(payload)

    if (sent) {
      if (_storage) {
        _storage.setItem('status', 'Enviando... (' + (currentChunkIndex + 1) + '/' + chunks.length + ')')
      }
    } else {
      addLog('Falha no envio parte ' + (currentChunkIndex + 1))
      if (_storage) {
        _storage.setItem('status', 'Erro: Conexão perdida. Abra o app no relógio e tente novamente.')
      }
      isSending = false
    }
  } else {
    addLog('Todas as partes enviadas. Enviando END...')
    var endPayload = { type: 'END' }
    trySend(endPayload)
    addLog('END enviado!')
    if (_storage) {
      _storage.setItem('status', 'Enviado com sucesso!')
    }
    isSending = false
  }
}

// =============================================
// AppSideService - Entry Point
// =============================================
AppSideService({
  onInit() {
    console.log('[APP-SIDE] ===== onInit STARTED =====')

    try {
      // --- Capture messaging and settings from the AppSideService context ---
      try {
        if (typeof settings !== 'undefined' && settings && settings.settingsStorage) {
          _storage = settings.settingsStorage
        }
      } catch (e) {}

      if (!_storage) {
        try {
          if (typeof settingsStorage !== 'undefined' && settingsStorage) {
            _storage = settingsStorage
          }
        } catch (e) {}
      }

      try {
        if (typeof messaging !== 'undefined' && messaging) {
          _messaging = messaging
        }
      } catch (e) {}

      addLog('onInit iniciado com sucesso!')
      addLog('storage: ' + (_storage ? 'OK' : 'INDISPONIVEL'))
      addLog('messaging: ' + (_messaging ? 'OK' : 'INDISPONIVEL'))

      // --- Initialize MessageBuilder ---
      try {
        messageBuilder.listen(() => {})
        addLog('MessageBuilder listen iniciado.')
      } catch (e) {
        addLog('Erro ao iniciar MessageBuilder listen: ' + e.message)
      }

      // --- Register settings change listener ---
      if (_storage) {
        var changeHandler = function (arg1, arg2, arg3) {
          var key = ''

          if (arg1 && typeof arg1 === 'object' && 'key' in arg1) {
            key = arg1.key
          } else {
            key = arg1
          }

          // AVOID INFINITE LOOP on debug logs and status writes
          if (key === 'debugLog' || key === 'status') {
            return
          }

          addLog('Mudanca: chave=' + key)
          if (key === 'transferTrigger') {
            startTransfer()
          }
        }

        var registered = false
        try {
          _storage.addListener('change', changeHandler)
          addLog("Listener registrado: addListener('change', cb)")
          registered = true
        } catch (e) {
          addLog('Listener style 1 falhou: ' + e.message)
        }

        if (!registered) {
          try {
            _storage.addEventListener('change', changeHandler)
            addLog("Listener registrado: addEventListener('change', cb)")
            registered = true
          } catch (e) {
            addLog('Listener style 2 falhou: ' + e.message)
          }
        }

        if (!registered) {
          try {
            _storage.addListener(changeHandler)
            addLog("Listener registrado: addListener(cb)")
            registered = true
          } catch (e) {
            addLog('Listener style 3 falhou: ' + e.message)
          }
        }

        if (!registered) {
          addLog('ERRO CRITICO: Nenhum listener pôde ser registrado!')
        }
      }

      // --- Register MessageBuilder events ---
      try {
        messageBuilder.on('call', function ({ payload }) {
          addLog('Recebeu mensagem do relogio!')
          if (!payload) return

          var message = null
          try {
            message = messageBuilder.buf2Json(payload)
            addLog('Msg decodificada: ' + JSON.stringify(message))
          } catch (e) {
            addLog('Erro decodificando: ' + e.message)
            return
          }

          if (message && message.type === 'ACK') {
            addLog('ACK recebido para chunk ' + message.index)
            if (isSending && message.index === currentChunkIndex) {
              currentChunkIndex++
              sendNextChunk()
            }
          }
        })
        addLog('Listener messageBuilder call registrado')
      } catch (e) {
        addLog('Erro registrando listener call: ' + e.message)
      }

      // --- Register peerSocket diagnostics ---
      if (_messaging && _messaging.peerSocket) {
        try {
          _messaging.peerSocket.addListener('open', function () {
            addLog('>>> peerSocket ABERTO! <<<')
          })
        } catch (e) {}

        try {
          _messaging.peerSocket.addListener('close', function () {
            addLog('peerSocket FECHADO!')
          })
        } catch (e) {}

        try {
          _messaging.peerSocket.addListener('error', function (err) {
            addLog('peerSocket ERRO: ' + (err ? (err.message || JSON.stringify(err)) : 'desconhecido'))
          })
        } catch (e) {}
      }

      addLog('onInit concluido com sucesso!')

    } catch (criticalError) {
      console.log('[APP-SIDE] CRITICAL ERROR:', criticalError)
      try {
        addLog('ERRO CRITICO: ' + criticalError.message)
      } catch (e) {
        console.log('[APP-SIDE] Could not log critical error')
      }
    }
  },

  onRun() {
    console.log('[APP-SIDE] onRun')
    addLog('onRun chamado')
  },

  onDestroy() {
    console.log('[APP-SIDE] onDestroy')
  }
})
