function safeLog(...args) {
  try {
    if (typeof console !== 'undefined' && console.log) {
      console.log(...args)
    }
  } catch (e) {
    // ignore
  }
}

function addLog(props, msg) {
  try {
    const prev = props.settingsStorage.getItem('debugLog') || ''
    const d = new Date()
    const ts = [d.getHours(), d.getMinutes(), d.getSeconds()].map(v => String(v).padStart(2, '0')).join(':')
    const newLog = '[' + ts + '] ' + msg + '\n' + prev
    props.settingsStorage.setItem('debugLog', newLog.substring(0, 2000))
  } catch (e) {
    safeLog('Error adding log:', e)
  }
}

function getSettingValue(storage, key) {
  const val = storage.getItem(key)
  if (!val) return ''
  const strVal = String(val)
  if (strVal.startsWith('{') && strVal.endsWith('}')) {
    try {
      const parsed = JSON.parse(strVal)
      if (parsed && typeof parsed === 'object') {
        if ('value' in parsed) {
          return parsed.value !== undefined && parsed.value !== null ? String(parsed.value) : ''
        }
        return JSON.stringify(parsed)
      }
    } catch (e) {
      // ignore
    }
  }
  return strVal
}

AppSettingsPage({
  build(props) {
    const status = props.settingsStorage.getItem('status') || 'Pronto para enviar.'
    const debugLog = props.settingsStorage.getItem('debugLog') || '(sem logs)'
    const textContent = getSettingValue(props.settingsStorage, 'textContent')
    const textLen = textContent.length

    return Section({}, [
      Section({}, [
        Text({
          style: {
            fontSize: '18px',
            fontWeight: 'bold',
            marginBottom: '10px'
          }
        }, 'T-Rex Reader - Logs')
      ]),
      Section({}, [
        TextInput({
          label: 'Texto do Livro (Cole aqui):',
          placeholder: 'Cole o conteúdo do seu arquivo .txt aqui...',
          settingsKey: 'textContent',
          multiline: true,
          rows: 10,
          value: textContent
        })
      ]),
      Section({}, [
        Text({
          style: { fontSize: '13px', color: '#888', marginTop: '5px' }
        }, 'Tamanho: ' + textLen + ' caracteres')
      ]),
      Section({}, [
        Text({
          style: {
            fontSize: '14px',
            color: status.indexOf('Erro') >= 0 ? '#ff3b30' :
                   status.indexOf('Enviando') >= 0 || status.indexOf('Aguardando') >= 0 ? '#007AFF' :
                   status.indexOf('sucesso') >= 0 ? '#34c759' : '#333',
            marginTop: '10px',
            marginBottom: '10px',
            fontWeight: 'bold'
          }
        }, 'Status: ' + status)
      ]),
      Section({}, [
        Button({
          label: 'Enviar para o Relógio',
          style: {
            fontSize: '16px',
            borderRadius: '30px',
            background: '#007AFF',
            color: 'white'
          },
          onClick: () => {
            safeLog('--- [SETTINGS] Botão "Enviar para o Relógio" CLICADO ---')
            let logs = ['Botão ENVIAR clicado']
            try {
              // Read directly from storage to get the freshest value!
              const freshText = getSettingValue(props.settingsStorage, 'textContent')
              const freshTextLen = freshText ? freshText.length : 0
              logs.push('fresh textContent length=' + freshTextLen)

              if (!freshText || freshText.trim() === '') {
                logs.push('Texto vazio - abortando')
                props.settingsStorage.setItem('status', 'Erro: O texto está vazio!')
              } else {
                logs.push('Status: Enviando...')
                props.settingsStorage.setItem('status', 'Enviando...')

                const trigger = Date.now().toString()
                logs.push('transferTrigger: ' + trigger)
                props.settingsStorage.setItem('transferTrigger', trigger)
              }
            } catch (e) {
              safeLog('[SETTINGS] ERRO no onClick:', e)
              logs.push('ERRO no onClick: ' + e.message)
              try {
                props.settingsStorage.setItem('status', 'Erro: ' + e.message)
              } catch (err) {
                safeLog('[SETTINGS] Erro ao gravar no storage:', err)
              }
            }
            addLog(props, logs.join(' | '))
          }
        })
      ]),
      Section({}, [
        Button({
          label: 'Limpar Texto',
          style: {
            fontSize: '14px',
            borderRadius: '30px',
            background: '#ff3b30',
            color: 'white',
            marginTop: '10px'
          },
          onClick: () => {
            try {
              props.settingsStorage.setItem('textContent', '')
              props.settingsStorage.setItem('status', 'Texto limpo.')
              addLog(props, 'Texto limpo pelo usuário')
            } catch (e) {
              addLog(props, 'Erro ao limpar: ' + e.message)
            }
          }
        })
      ]),
      Section({}, [
        Button({
          label: 'Limpar Logs',
          style: {
            fontSize: '14px',
            borderRadius: '30px',
            background: '#888',
            color: 'white',
            marginTop: '5px'
          },
          onClick: () => {
            try {
              props.settingsStorage.setItem('debugLog', '')
            } catch (e) {
              safeLog('Error clearing logs:', e)
            }
          }
        })
      ]),
      Section({}, [
        Text({
          style: {
            fontSize: '13px',
            fontWeight: 'bold',
            marginTop: '15px',
            color: '#333'
          }
        }, '--- LOGS ---'),
        Text({
          style: {
            fontSize: '12px',
            color: '#444',
            marginTop: '5px',
            padding: '8px',
            background: '#f9f9f9',
            borderRadius: '8px'
          }
        }, debugLog)
      ])
    ])
  }
})