import { createWidget, deleteWidget, widget, align, text_style } from '@zos/ui'
import { LocalStorage } from '@zos/storage'
import { readFileSync, writeFileSync, rmSync, statSync } from '@zos/fs'
import { onKey, KEY_UP, KEY_DOWN, KEY_EVENT_CLICK } from '@zos/interaction'
import { scrollTo } from '@zos/page'
import { px } from '@zos/utils'

let localStorage = null

// Helper to decode UTF-8 ArrayBuffer to String without Node's Buffer
function arrayBufferToString(buf) {
  if (!buf) return ''
  try {
    const array = new Uint8Array(buf)
    let out = ''
    const len = array.length
    let i = 0
    while (i < len) {
      const c = array[i++]
      switch (c >> 4) { 
        case 0: case 1: case 2: case 3: case 4: case 5: case 6: case 7:
          out += String.fromCharCode(c)
          break
        case 12: case 13:
          const char2 = array[i++]
          out += String.fromCharCode(((c & 0x1F) << 6) | (char2 & 0x3F))
          break
        case 14:
          const char3 = array[i++]
          const char4 = array[i++]
          out += String.fromCharCode(((c & 0x0F) << 12) | ((char3 & 0x3F) << 6) | ((char4 & 0x3F) << 0))
          break
      }
    }
    return out
  } catch (e) {
    console.log('Error in arrayBufferToString:', e)
    return ''
  }
}

// Helper to encode String to UTF-8 ArrayBuffer without Node's Buffer
function stringToArrayBuffer(str) {
  if (!str) return new ArrayBuffer(0)
  try {
    const utf8 = []
    for (let i = 0; i < str.length; i++) {
      let charcode = str.charCodeAt(i)
      if (charcode < 0x80) utf8.push(charcode)
      else if (charcode < 0x800) {
        utf8.push(0xc0 | (charcode >> 6), 0x80 | (charcode & 0x3f))
      } else if (charcode < 0xd800 || charcode >= 0xe000) {
        utf8.push(0xe0 | (charcode >> 12), 0x80 | ((charcode >> 6) & 0x3f), 0x80 | (charcode & 0x3f))
      } else {
        i++
        charcode = 0x10000 + (((charcode & 0x3ff) << 10) | (str.charCodeAt(i) & 0x3ff))
        utf8.push(0xf0 | (charcode >> 18), 0x80 | ((charcode >> 12) & 0x3f), 0x80 | ((charcode >> 6) & 0x3f), 0x80 | (charcode & 0x3f))
      }
    }
    const result = new Uint8Array(utf8)
    return result.buffer
  } catch (e) {
    console.log('Error in stringToArrayBuffer:', e)
    return new ArrayBuffer(0)
  }
}

// State variables
let totalChunks = 0
let currentChunkIndex = 0
let currentScrollY = 0
let isReceiving = false
let receiveProgress = 0
let receiveTotal = 0

// UI widgets
let textWidget = null
let headerWidget = null
let footerWidget = null
let statusWidget = null

// Estimate text height based on content to set TEXT widget height properly
function estimateTextHeight(text) {
  if (!text) return 0
  const charsPerLine = 17 // Safe estimate for 28px font size on 360px width
  const lineHeight = 40 // Font size 28px + spacing
  let lines = 0
  
  const paragraphs = text.split('\n')
  for (let i = 0; i < paragraphs.length; i++) {
    const len = paragraphs[i].length
    lines += Math.max(1, Math.ceil(len / charsPerLine))
  }
  
  return lines * lineHeight
}

// Load metadata about the currently saved book
function loadMetadata() {
  try {
    const metaStr = readFileSync({
      path: 'meta.json',
      options: { encoding: 'utf8' }
    })
    if (metaStr) {
      const meta = JSON.parse(metaStr)
      totalChunks = meta.total || 0
      return true
    }
  } catch (e) {
    console.log('Error loading metadata:', e)
  }
  totalChunks = 0
  return false
}

// Save metadata
function saveMetadata() {
  try {
    writeFileSync({
      path: 'meta.json',
      data: JSON.stringify({ total: totalChunks }),
      options: { encoding: 'utf8' }
    })
  } catch (e) {
    console.log('Error saving metadata:', e)
  }
}

// Delete all chunk files to clean up storage
function clearOldChunks() {
  loadMetadata()
  console.log(`Clearing ${totalChunks} old chunks`)
  for (let i = 0; i < totalChunks; i++) {
    try {
      rmSync({ path: `chunk_${i}.txt` })
    } catch (e) {
      // ignore
    }
  }
  try {
    rmSync({ path: 'meta.json' })
  } catch (e) {
    // ignore
  }
  totalChunks = 0
  currentChunkIndex = 0
  localStorage.setItem('currentChunk', 0)
  localStorage.setItem('scrollY', 0)
}

Page({
  onInit() {
    console.log('Device App Page onInit')
    localStorage = new LocalStorage()
    loadMetadata()
    currentChunkIndex = localStorage.getItem('currentChunk', 0)
    currentScrollY = localStorage.getItem('scrollY', 0)
  },

  build() {
    console.log('Device App Page build')
    this.initMessaging()
    this.initInteraction()
    this.renderState()
  },

  onDestroy() {
    console.log('Device App Page onDestroy')
  },

  // Initialize Bluetooth Messaging with the phone
  initMessaging() {
    const { messageBuilder } = getApp()._options.globalData
    if (!messageBuilder) {
      console.log('Error: messageBuilder not available in globalData')
      return
    }

    messageBuilder.on('call', ({ payload: buf }) => {
      console.log('Watch received MessageBuilder call')
      if (!buf) return
      let payload
      try {
        payload = messageBuilder.buf2Json(buf)
      } catch (e) {
        console.log('Error parsing MessageBuilder payload:', e)
        return
      }

      if (payload.type === 'START') {
        isReceiving = true
        receiveProgress = 0
        receiveTotal = payload.total
        clearOldChunks()
        this.renderState()
      } else if (payload.type === 'CHUNK') {
        isReceiving = true
        receiveProgress = payload.index + 1
        receiveTotal = payload.total

        // Save chunk to storage
        try {
          writeFileSync({
            path: `chunk_${payload.index}.txt`,
            data: payload.content,
            options: { encoding: 'utf8' }
          })
          console.log(`Saved chunk_${payload.index}.txt`)

          // Send ACK back to companion to get next chunk
          const ackMsg = {
            type: 'ACK',
            index: payload.index
          }
          messageBuilder.call(ackMsg)
        } catch (e) {
          console.log('Error saving chunk:', e)
        }
        this.renderState()
      } else if (payload.type === 'END') {
        isReceiving = false
        totalChunks = receiveTotal
        saveMetadata()
        currentChunkIndex = 0
        currentScrollY = 0
        localStorage.setItem('currentChunk', 0)
        localStorage.setItem('scrollY', 0)
        this.renderState()
      }
    })
  },

  // Map physical keys (Up/Down buttons)
  initInteraction() {
    onKey({
      callback: (key, event) => {
        if (event !== KEY_EVENT_CLICK) return false

        // Fetch current text and calculate max scroll limits
        let currentText = ''
        try {
          currentText = readFileSync({
            path: `chunk_${currentChunkIndex}.txt`,
            options: { encoding: 'utf8' }
          }) || ''
        } catch (e) {
          // ignore
        }

        const textHeight = Math.max(40, estimateTextHeight(currentText))
        const totalHeight = textHeight + 230
        const maxScrollY = Math.max(0, totalHeight - 480)

        if (key === KEY_DOWN) {
          if (currentScrollY < maxScrollY) {
            // Scroll down a screen page (comfortable step size for circular screen)
            currentScrollY = Math.min(maxScrollY, currentScrollY + 260)
            localStorage.setItem('scrollY', currentScrollY)
            scrollTo({ y: -currentScrollY })
          } else if (currentChunkIndex + 1 < totalChunks) {
            // Advance to next chunk
            this.loadChunk(currentChunkIndex + 1, false)
          }
          return true // prevent default
        }

        if (key === KEY_UP) {
          if (currentScrollY > 0) {
            // Scroll up a screen page
            currentScrollY = Math.max(0, currentScrollY - 260)
            localStorage.setItem('scrollY', currentScrollY)
            scrollTo({ y: -currentScrollY })
          } else if (currentChunkIndex > 0) {
            // Go back to previous chunk, starting from its bottom
            this.loadChunk(currentChunkIndex - 1, true)
          }
          return true // prevent default
        }

        return false
      }
    })
  },

  // Load and render a specific chunk
  loadChunk(index, startAtBottom = false) {
    currentChunkIndex = index
    localStorage.setItem('currentChunk', index)

    let text = ''
    try {
      text = readFileSync({
        path: `chunk_${index}.txt`,
        options: { encoding: 'utf8' }
      }) || 'Erro ao carregar chunk.'
    } catch (e) {
      text = 'Arquivo não encontrado.'
      console.log('Error reading chunk file:', e)
    }

    const textHeight = Math.max(40, estimateTextHeight(text))
    if (startAtBottom) {
      const totalHeight = textHeight + 230
      currentScrollY = Math.max(0, totalHeight - 480)
    } else {
      currentScrollY = 0
    }
    localStorage.setItem('scrollY', currentScrollY)

    this.renderReaderUI(text, textHeight)
    scrollTo({ y: -currentScrollY })
  },

  // Render state depending on whether receiving or reading
  renderState() {
    // Clear previous widgets
    this.clearWidgets()

    if (isReceiving) {
      statusWidget = createWidget(widget.TEXT, {
        x: px(60),
        y: px(180),
        w: px(360),
        h: px(120),
        color: 0x3df27e,
        text_size: px(26),
        align_h: align.CENTER_H,
        align_v: align.CENTER_V,
        text_style: text_style.WRAP,
        text: `Recebendo Livro...\nProgresso: ${receiveProgress}/${receiveTotal}`
      })
      return
    }

    if (totalChunks === 0) {
      statusWidget = createWidget(widget.TEXT, {
        x: px(60),
        y: px(180),
        w: px(360),
        h: px(120),
        color: 0xaaaaaa,
        text_size: px(26),
        align_h: align.CENTER_H,
        align_v: align.CENTER_V,
        text_style: text_style.WRAP,
        text: 'Nenhum texto aqui'
      })
      return
    }

    // Load active chunk
    let text = ''
    try {
      text = readFileSync({
        path: `chunk_${currentChunkIndex}.txt`,
        options: { encoding: 'utf8' }
      })
    } catch (e) {
      console.log('Error reading chunk file:', e)
    }

    if (!text) {
      statusWidget = createWidget(widget.TEXT, {
        x: px(60),
        y: px(180),
        w: px(360),
        h: px(120),
        color: 0xff6b6b,
        text_size: px(26),
        align_h: align.CENTER_H,
        align_v: align.CENTER_V,
        text_style: text_style.WRAP,
        text: 'Erro ao carregar livro.\nEnvie novamente pelo celular.'
      })
      return
    }

    const textHeight = Math.max(40, estimateTextHeight(text))
    this.renderReaderUI(text, textHeight)
    // Scroll back to last saved position
    scrollTo({ y: -currentScrollY })
  },

  // Render main reading layout
  renderReaderUI(text, textHeight) {
    this.clearWidgets()

    // Header info (will scroll)
    headerWidget = createWidget(widget.TEXT, {
      x: px(60),
      y: px(45),
      w: px(360),
      h: px(35),
      color: 0xaaaaaa,
      text_size: px(20),
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
      text: `--- Página ${currentChunkIndex + 1} de ${totalChunks} ---`
    })

    // Content text (will scroll)
    textWidget = createWidget(widget.TEXT, {
      x: px(60),
      y: px(90),
      w: px(360),
      h: px(textHeight),
      color: 0xffffff,
      text_size: px(28),
      align_h: align.LEFT,
      align_v: align.TOP,
      text_style: text_style.WRAP,
      text: text
    })

    // Footer info (will scroll)
    footerWidget = createWidget(widget.TEXT, {
      x: px(60),
      y: px(90 + textHeight + 20),
      w: px(360),
      h: px(40),
      color: 0xaaaaaa,
      text_size: px(20),
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
      text: `[ Fim da Página - Clique Down ]`
    })
  },

  // Helper to remove active widgets
  clearWidgets() {
    if (textWidget) {
      deleteWidget(textWidget)
      textWidget = null
    }
    if (headerWidget) {
      deleteWidget(headerWidget)
      headerWidget = null
    }
    if (footerWidget) {
      deleteWidget(footerWidget)
      footerWidget = null
    }
    if (statusWidget) {
      deleteWidget(statusWidget)
      statusWidget = null
    }
  }
})

