/**
 * Give the page a turn (input, painting) in the middle of a long job. A
 * message to ourselves runs right after pending events, and, unlike a
 * setTimeout, browsers do not slow it to once a second in a background tab,
 * so an export left running in another tab keeps its speed.
 */
export function yieldToPage(): Promise<void> {
  return new Promise((resolve) => {
    const ch = new MessageChannel();
    ch.port1.onmessage = () => {
      ch.port1.close();
      resolve();
    };
    ch.port2.postMessage(null);
  });
}
