import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, HashRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { App } from './app/App'
import { ViewerProvider } from './app/viewer'
import './app/base.css'

const client = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 15_000 }, mutations: { retry: false } },
})
const Router = import.meta.env.BASE_URL === '/' ? BrowserRouter : HashRouter

createRoot(document.getElementById('root')!).render(
  <StrictMode><QueryClientProvider client={client}><Router><ViewerProvider><App /></ViewerProvider></Router></QueryClientProvider></StrictMode>,
)
