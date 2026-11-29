import { beforeEach, describe, expect, it, vi } from 'vitest'

const okJob = { ok: true, status: 'printed' as const, error: null, attempts: 1 }

const mocks = vi.hoisted(() => ({
  imin: {
    connect: vi.fn(async () => true),
    disconnect: vi.fn(async () => {}),
    print: vi.fn(async () => true),
    printJob: vi.fn(async (_jobId: string, _data: Uint8Array) => {
      void _jobId
      void _data
      return okJob
    }),
    setPaperWidth: vi.fn(),
    onStatusChange: vi.fn(() => () => {}),
    isSupported: vi.fn(() => true),
    status: 'connected',
    error: '',
    reconnect: vi.fn(async () => true),
    connectNetwork: vi.fn(async () => ({ ok: true })),
    connectUsb: vi.fn(async () => ({ ok: true })),
    scanNetwork: vi.fn(async () => ({ ok: true, hosts: [] })),
    listUsbPrinters: vi.fn(async () => []),
  },
  bluetooth: {
    connect: vi.fn(async () => true),
    disconnect: vi.fn(async (_options?: { keepConfig?: boolean }) => {
      void _options
    }),
    write: vi.fn(async () => true),
    onStatusChange: vi.fn(() => () => {}),
    isSupported: vi.fn(() => true),
    status: 'connected',
    error: '',
  },
  storage: {
    loadPrinterConfig: vi.fn(),
    savePrinterConfig: vi.fn(),
    clearPrinterConfig: vi.fn(),
  },
}))

vi.mock('../bluetooth', () => ({ printer: mocks.bluetooth }))
vi.mock('../imin-sdk', () => ({ iminPrinter: mocks.imin }))
vi.mock('../storage', () => mocks.storage)
vi.mock('../defaults', () => ({ defaultPrinterConfig: () => null }))

const config = {
  deviceId: 'imin-built-in',
  deviceName: 'iMin',
  width: '58mm' as const,
  connectionType: 'imin' as const,
}

beforeEach(() => {
  vi.resetModules()
  mocks.storage.loadPrinterConfig.mockReset()
  mocks.storage.loadPrinterConfig.mockReturnValue(null)
  mocks.storage.savePrinterConfig.mockReset()
  mocks.storage.clearPrinterConfig.mockReset()
  mocks.imin.connect.mockReset()
  mocks.imin.connect.mockResolvedValue(true)
  mocks.imin.printJob.mockReset()
  mocks.imin.printJob.mockResolvedValue(okJob)
  mocks.imin.setPaperWidth.mockReset()
  mocks.imin.status = 'connected'
  mocks.bluetooth.write.mockReset()
  mocks.bluetooth.write.mockResolvedValue(true)
  mocks.bluetooth.disconnect.mockReset()
  mocks.bluetooth.disconnect.mockImplementation(async () => {})
  mocks.bluetooth.connect.mockReset()
  mocks.bluetooth.connect.mockResolvedValue(true)
  mocks.bluetooth.error = ''
})

describe('unified printer', () => {
  it('applies the saved paper width when connecting to the iMin printer', async () => {
    const { printer } = await import('../index')

    await expect(printer.connect(config)).resolves.toBe(true)
    expect(mocks.imin.setPaperWidth).toHaveBeenCalledWith('58mm')
  })

  it('does not leave a failed iMin connection marked as active', async () => {
    const { printer } = await import('../index')
    mocks.imin.connect.mockResolvedValueOnce(false)

    await expect(printer.connect(config)).resolves.toBe(false)
    expect(printer.connectionType).toBeNull()
  })

  it('serializes iMin print jobs instead of sending them concurrently', async () => {
    const { printer } = await import('../index')
    await printer.connect(config)

    let releaseFirst!: () => void
    const firstGate = new Promise<void>((resolve) => { releaseFirst = resolve })
    mocks.imin.printJob.mockImplementationOnce(async () => {
      await firstGate
      return okJob
    })

    const first = printer.printReceipt(new Uint8Array([1]), 'job-1')
    const second = printer.printReceipt(new Uint8Array([2]), 'job-2')
    await Promise.resolve()
    await Promise.resolve()

    expect(mocks.imin.printJob).toHaveBeenCalledTimes(1)
    releaseFirst()
    await Promise.all([first, second])

    expect(mocks.imin.printJob).toHaveBeenCalledTimes(2)
    expect(mocks.imin.printJob.mock.calls[1][0]).toBe('job-2')
  })

  it('serializes printer connection changes', async () => {
    const { printer } = await import('../index')
    let releaseConnect!: (connected: boolean) => void
    mocks.imin.connect.mockImplementationOnce(
      () => new Promise<boolean>((resolve) => { releaseConnect = resolve }),
    )

    const first = printer.connect(config)
    const second = printer.connect({ ...config, width: '80mm' })
    expect(mocks.imin.connect).toHaveBeenCalledTimes(1)

    releaseConnect(true)
    await Promise.all([first, second])
    expect(mocks.imin.connect).toHaveBeenCalledTimes(2)
  })

  it('keeps queued print jobs ordered when the caller re-enqueues after its job settles', async () => {
    const { printer } = await import('../index')
    await printer.connect(config)

    let releaseFirst!: () => void
    const firstGate = new Promise<void>((resolve) => { releaseFirst = resolve })
    const order: string[] = []
    mocks.imin.printJob.mockImplementation(async (_jobId) => {
      void _jobId
      order.push(_jobId)
      if (_jobId === 'job-1') await firstGate
      return okJob
    })

    const first = printer.printReceipt(new Uint8Array([1]), 'job-1')
    const second = printer.printReceipt(new Uint8Array([2]), 'job-2')
    const third = first.then(() => printer.printReceipt(new Uint8Array([3]), 'job-3'))

    releaseFirst()
    await Promise.all([first, second, third])

    expect(order).toEqual(['job-1', 'job-2', 'job-3'])
  })

  it('does not clear the saved config when force reconnecting Bluetooth', async () => {
    const { printer } = await import('../index')
    const bluetoothConfig = {
      deviceId: 'bluetooth-printer',
      deviceName: 'Bluetooth',
      width: '80mm' as const,
      connectionType: 'bluetooth' as const,
    }
    mocks.storage.loadPrinterConfig.mockReturnValue(bluetoothConfig)
    await printer.connect(bluetoothConfig)

    await expect(printer.forceReconnect()).resolves.toBe(true)
    expect(mocks.bluetooth.disconnect).toHaveBeenCalledWith({ keepConfig: true })
    expect(mocks.bluetooth.connect).toHaveBeenLastCalledWith(bluetoothConfig)
    expect(mocks.storage.clearPrinterConfig).not.toHaveBeenCalled()
  })

  it('surfaces the Bluetooth write error through printer.error', async () => {
    const { printer } = await import('../index')
    const bluetoothConfig = {
      deviceId: 'bluetooth-printer',
      deviceName: 'Bluetooth',
      width: '80mm' as const,
      connectionType: 'bluetooth' as const,
    }
    await printer.connect(bluetoothConfig)
    mocks.bluetooth.write.mockResolvedValueOnce(false)
    mocks.bluetooth.error = 'spp-write-failed'

    await expect(printer.print(new Uint8Array([1]))).resolves.toBe(false)
    expect(printer.error).toBe('spp-write-failed')
  })
})
