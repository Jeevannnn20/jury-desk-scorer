import path from 'node:path'
process.env.JURY_DATA??=path.resolve('.jury/dashboard')
process.env.JURY_OLLAMA_PORT??='11435'
process.env.JURY_OLLAMA_CONTEXT??='8192'
process.env.JURY_OLLAMA_GPU_LAYERS??='99'
process.env.JURY_OLLAMA_MODEL??='qwen3:1.7b'
process.env.JURY_LOCAL_ONLY='1'
process.env.JURY_START_PAUSED='1'
await import('./server.mjs')
