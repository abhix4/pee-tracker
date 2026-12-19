export const keyboard = {
  keyboard: [
    ["💧 Log Pee", "🥛 Log Water"],
    ["📊 Statistics", "📅 History"],
    ["⏱ Session", "↩️ Undo"],
    ["⚙️ Settings", "❓ Help"],
  ],
  resize_keyboard: true,
  is_persistent: true,
};
export function inline(rows: [string, string][][]) {
  return {
    inline_keyboard: rows.map((r) =>
      r.map(([text, callback_data]) => ({ text, callback_data })),
    ),
  };
}
export const waterKeyboard = inline([
  [
    ["100 ml", "water:100"],
    ["250 ml", "water:250"],
    ["500 ml", "water:500"],
  ],
  [["Custom amount", "water:custom"]],
]);
export const historyKeyboard = inline([
  [
    ["Today", "history:today"],
    ["Yesterday", "history:yesterday"],
  ],
  [
    ["Last 7 days", "history:7"],
    ["Last 30 days", "history:30"],
  ],
  [["Previous sessions", "history:sessions"]],
  [["Delete history…", "delete:history"]],
]);
