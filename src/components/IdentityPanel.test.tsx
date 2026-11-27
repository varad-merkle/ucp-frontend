import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { IdentityStatus } from '../lib/types'
import { AgentError, api } from '../test/mockApi'
import { IdentityPanel } from './IdentityPanel'

vi.mock('../lib/api', () => import('../test/mockApi'))

const STATUS: IdentityStatus = {
  enabled: true,
  shop: { linked: false, account: null },
  stores: [
    { id: 'pier1', name: 'Pier 1', supported: true, configured: true, linked: false, via: null, error: null },
    { id: 'allbirds', name: 'Allbirds', supported: true, configured: true, linked: true, via: 'oauth', error: null },
    { id: 'fc', name: 'Furniture City', supported: true, configured: true, linked: true, via: 'chained', error: null },
    { id: 'ax', name: 'Auto-Xpert', supported: true, configured: true, linked: false, via: null, error: 'refused' },
    { id: 'hidden', name: 'Not configured', supported: true, configured: false, linked: false, via: null, error: null },
  ],
}

beforeEach(() => {
  vi.resetAllMocks()
  window.history.replaceState(null, '', '/')
})

describe('IdentityPanel', () => {
  it('stays hidden until linking is turned on', async () => {
    const { container } = render(<IdentityPanel />)
    await waitFor(() => expect(api.identity).toHaveBeenCalled())
    expect(container).toBeEmptyDOMElement()
  })

  it('stays hidden when the status cannot be loaded', async () => {
    api.identity.mockRejectedValueOnce(new Error('down'))
    const { container } = render(<IdentityPanel />)
    await waitFor(() => expect(api.identity).toHaveBeenCalled())
    expect(container).toBeEmptyDOMElement()
  })

  it('lists each store’s link state and starts linking', async () => {
    api.identity.mockResolvedValueOnce(STATUS)
    const user = userEvent.setup()
    render(<IdentityPanel />)
    expect(await screen.findByText('One sign-in links every store')).toBeInTheDocument()
    expect(screen.getByText('Shopping as guest')).toBeInTheDocument()
    expect(screen.getByText('Linked')).toBeInTheDocument()
    expect(screen.getByText('Linked through Shop')).toBeInTheDocument()
    expect(screen.getByText('Shop link refused: sign in to the store')).toBeInTheDocument()
    expect(screen.queryByText('Not configured')).toBeNull()

    api.linkIdentity.mockRejectedValueOnce(new AgentError('Pier 1 is not set up for linking'))
    await user.click(screen.getAllByRole('button', { name: 'Sign in' })[0])
    expect(api.linkIdentity).toHaveBeenCalledWith('pier1')
    expect(await screen.findByRole('status')).toHaveTextContent('Pier 1 is not set up for linking')

    // Success navigates away to the store, so the panel stays locked meanwhile.
    await user.click(screen.getByRole('button', { name: 'Connect' }))
    expect(api.linkIdentity).toHaveBeenLastCalledWith('shop')
    expect(screen.getByRole('button', { name: 'Opening…' })).toBeDisabled()
  })

  it('unlinks the Shop account and a store, and reports a failure', async () => {
    api.identity.mockResolvedValueOnce({ ...STATUS, shop: { linked: true, account: 'harry@example.com' } })
    api.unlinkIdentity.mockResolvedValueOnce({ ...STATUS, shop: { linked: false, account: null } })
    const user = userEvent.setup()
    render(<IdentityPanel />)
    await user.click(await screen.findByRole('button', { name: 'Disconnect' }))
    expect(api.unlinkIdentity).toHaveBeenCalledWith('shop')
    expect(await screen.findByRole('button', { name: 'Connect' })).toBeInTheDocument()

    api.unlinkIdentity.mockRejectedValueOnce(new Error('boom'))
    await user.click(screen.getByRole('button', { name: 'Unlink' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Could not unlink.')
    api.linkIdentity.mockRejectedValueOnce(new Error('boom'))
    await user.click(screen.getAllByRole('button', { name: 'Sign in' })[0])
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Could not start linking.'))
  })

  it('says how a store sign-in ended, then clears it from the address bar', async () => {
    api.identity.mockResolvedValue(STATUS)
    window.history.replaceState(null, '', '/?identity=linked&target=shop')
    const { unmount } = render(<IdentityPanel />)
    expect(await screen.findByRole('status')).toHaveTextContent('Shop account connected.')
    expect(window.location.search).toBe('')
    unmount()

    window.history.replaceState(null, '', '/?identity=linked&target=pier1')
    const second = render(<IdentityPanel />)
    expect(await screen.findByRole('status')).toHaveTextContent('Store account linked.')
    second.unmount()

    window.history.replaceState(null, '', '/?identity=error&reason=Access%20denied')
    const third = render(<IdentityPanel />)
    expect(await screen.findByRole('status')).toHaveTextContent('Access denied')
    third.unmount()

    window.history.replaceState(null, '', '/?identity=error')
    render(<IdentityPanel />)
    expect(await screen.findByRole('status')).toHaveTextContent('Linking did not complete.')
    api.identity.mockReset()
  })
})
