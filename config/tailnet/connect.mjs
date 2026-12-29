// Connects stdin and stdout to a machine of the tailnet, through the proxy of
// compose.tailnet.yaml: node connect.mjs HOST PORT. For SSH's ProxyCommand.
import { request } from 'node:http'

const [host, port] = process.argv.slice(2)
const fail = (reason) => {
  console.error(`tailnet: cannot reach ${host}:${port}: ${reason}`)
  process.exit(1)
}

const timer = setTimeout(() => fail('no answer (does your Tailscale policy allow it?)'), 20_000)
request(process.env.TAILNET_PROXY, { method: 'CONNECT', path: `${host}:${port}` })
  .on('error', (error) => fail(error.message))
  .on('connect', (response, socket, head) => {
    clearTimeout(timer)
    if (response.statusCode !== 200) fail(response.headers['tailscale-connect-error'] ?? response.statusCode)
    socket.on('error', (error) => fail(error.message))
    socket.on('close', () => process.exit())
    process.stdout.write(head)
    process.stdin.pipe(socket)
    socket.pipe(process.stdout)
  })
  .end()
