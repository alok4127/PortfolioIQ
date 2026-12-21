import {defineConfig} from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins:[react()],
  server:{proxy:{'/api':'http://127.0.0.1:8090'}},
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'charts', test: /node_modules[\\/]recharts[\\/]/ },
            { name: 'react', test: /node_modules[\\/](react|react-dom|react-router(-dom)?|@tanstack[\\/]react-query)[\\/]/ }
          ]
        }
      }
    }
  }
})
