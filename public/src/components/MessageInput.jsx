import React, { useState } from "react";

export default function MessageInput({ onSend }) {
  const [msg, setMsg] = useState("");

  const handleSend = () => {
    if (msg.trim()) {
      onSend(msg);
      setMsg("");
    }
  };

  return (
    <div className="flex mt-4">
      <input
        type="text"
        placeholder="Type a message..."
        value={msg}
        onChange={(e) => setMsg(e.target.value)}
        className="flex-1 px-4 py-2 rounded-l-lg bg-gray-700 text-white focus:outline-none"
      />
      <button
        onClick={handleSend}
        className="px-6 py-2 bg-green-600 hover:bg-green-700 rounded-r-lg"
      >
        Send
      </button>
    </div>
  );
}
