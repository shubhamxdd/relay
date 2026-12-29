// OpenSSH uses 255 for both network errors and permanent failures.
// Only retry a recognized transport diagnostic at the end of the stream.
export function retryDelay(code: number, tail: string, attempt: number) {
  if (code !== 255 || attempt >= 3) return 0;
  const last =
    tail
      .trimEnd()
      .split(/[\r\n]/)
      .at(-1) ?? "";
  if (
    !/^(?:ssh: connect to host .+ port \d+: (?:Connection timed out|Connection refused|No route to host|Network is unreachable)|Connection to .+ (?:timed out|closed by remote host)\.?|client_loop: send disconnect: (?:Broken pipe|Connection reset by peer)|(?:read|write): Connection reset by peer|Timeout, server .+ not responding\.)$/i.test(
      last,
    )
  )
    return 0;
  return [5, 10, 20][attempt];
}
