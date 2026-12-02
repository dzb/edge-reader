import { readTxtBook, type TxtImport } from '../lib/txt'

interface Request {
  data: ArrayBuffer
  name: string
}

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<Request>) => void) | null
  postMessage: (message: unknown, transfer?: Transferable[]) => void
}

scope.onmessage = async (event) => {
  const { data, name } = event.data
  try {
    const result: TxtImport = await readTxtBook(data, name, (percent, label) => {
      scope.postMessage({ type: 'progress', percent, label })
    })
    scope.postMessage({ type: 'done', meta: result.meta, data: result.data }, [result.data])
  } catch (error) {
    scope.postMessage({
      type: 'error',
      message: error instanceof Error ? error.message : String(error),
    })
  }
}
