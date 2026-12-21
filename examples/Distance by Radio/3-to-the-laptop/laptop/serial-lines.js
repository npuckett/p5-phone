// serial-lines.js: reads lines of text from a board on a USB cable.
// Web Serial works in Chrome and Edge on a laptop. Not on a phone, and not in Safari or Firefox.
//
//   connectSerial(onLine)   asks which port, opens it, and calls onLine(text) for every line.
//                           Call it from a click: the browser only asks after a click.
//   disconnectSerial()      closes the port
//   serialStatus            words for the screen: what the connection is doing
//   serialConnected         true while the port is open

let serialPort = null;
let serialReader = null;
let serialConnected = false;
let serialStatus = 'Not connected. Plug in the board and press Connect.';

function serialSupported() {
  return 'serial' in navigator;
}

async function connectSerial(onLine) {
  if (!serialSupported()) {
    serialStatus = 'No Web Serial here. Use Chrome on a laptop.';
    return;
  }
  try {
    // 0x303a is Espressif. The list only shows ESP32 boards
    serialPort = await navigator.serial.requestPort({ filters: [{ usbVendorId: 0x303a }] });
    await serialPort.open({ baudRate: 115200 });
    // The ESP32-C3 restarts, or waits to be programmed, when the two control lines (RTS and DTR)
    // change in some orders. Both low is safe. Lower RTS first, then DTR
    await serialPort.setSignals({ requestToSend: false });
    await serialPort.setSignals({ dataTerminalReady: false });
  } catch (err) {
    serialStatus = String(err.message || err).indexOf('open') >= 0
      ? 'The port is busy. Close the Arduino Serial Monitor and try again.'
      : 'No board chosen. Press Connect and pick the board.';
    return;
  }
  serialConnected = true;
  serialStatus = 'Connected. Waiting for the board...';
  readLines(onLine);
}

async function readLines(onLine) {
  const decoder = new TextDecoderStream();
  const closed = serialPort.readable.pipeTo(decoder.writable).catch(function () {});
  serialReader = decoder.readable.getReader();
  let waiting = '';
  try {
    while (true) {
      const { value, done } = await serialReader.read();
      if (done) break;
      waiting += value;
      let end = waiting.indexOf('\n');
      while (end >= 0) {
        const line = waiting.slice(0, end).trim();
        waiting = waiting.slice(end + 1);
        if (line) onLine(line);
        end = waiting.indexOf('\n');
      }
    }
  } catch (err) {
    serialStatus = 'The board was unplugged. Plug it in and press Connect.';
  }
  serialReader.releaseLock();
  await closed;
  try {
    await serialPort.close();
  } catch (err) {
    // already closed
  }
  serialConnected = false;
}

async function disconnectSerial() {
  if (serialReader) {
    try {
      await serialReader.cancel();
    } catch (err) {
      // already gone
    }
  }
  serialStatus = 'Not connected. Press Connect.';
}
