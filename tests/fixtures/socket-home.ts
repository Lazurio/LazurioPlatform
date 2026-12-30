/** The directory for a temporary home that holds a computer's Unix socket.
 * The socket's path must fit `sun_path`: with
 * `lzc-XXXXXX/.local/state/lazurio/computers/<id>.sock` under a long
 * temporary directory the broker refuses the home as too long (#1065). */
export const socketHomeParent = () => "/tmp";
