import { hc } from 'hono/client'
import type { AppType } from 'backend/app'

const api = hc<AppType>('/')
export default api