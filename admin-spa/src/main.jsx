import React from 'react'
import ReactDOM from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router-dom'
import { PaletteProvider } from './PaletteProvider.jsx'
import { PaletteSwitcher } from './components/PaletteSwitcher.jsx'
import App from './App.jsx'
import { adminScreenRoutes } from './routes.jsx'
import './styles.css'

const router = createBrowserRouter([
  {
    element: <App />,
    children: adminScreenRoutes,
  },
])

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <PaletteProvider>
      <PaletteSwitcher />
      <RouterProvider router={router} />
    </PaletteProvider>
  </React.StrictMode>,
)
