import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { ADMIN_LANDING_PATH, adminScreenRoutes } from './routes.jsx'

function routeFor(path) {
  return adminScreenRoutes.find((route) => route.path === path)
}

it('opens the admin portal on Signups', () => {
  expect(ADMIN_LANDING_PATH).toBe('/signups')
  render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="/" element={routeFor('/').element} />
        <Route path="/signups" element={<h1>Signups page</h1>} />
      </Routes>
    </MemoryRouter>,
  )
  expect(screen.getByRole('heading', { name: 'Signups page' })).toBeInTheDocument()
})

it('keeps Operations at its own address', () => {
  expect(routeFor('/operations')).toBeDefined()
  expect(routeFor('/signups')).toBeDefined()
})
