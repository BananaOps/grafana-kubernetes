// Jest setup provided by Grafana scaffolding
import './.config/jest-setup';

// The Grafana setup gives React the MessageChannel of Node, whose open ports keep
// the process alive: jest would hang after the last test. Close them.
const NodeMessageChannel = global.MessageChannel;
const channels = [];
global.MessageChannel = function MessageChannel() {
  const channel = new NodeMessageChannel();
  channels.push(channel);
  return channel;
};
afterAll(() => channels.forEach((c) => c.port1.close()));
