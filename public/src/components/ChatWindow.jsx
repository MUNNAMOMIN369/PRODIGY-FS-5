import React, { useState } from "react";
import MessageInput from "./MessageInput";

export default function ChatWindow({ user, activeRoom }) {
  const [messages, setMessages] = useState([]);

  const handleSend = (msg) => {
    setMessages([...messages, { sender: user, text: msg, time: new Date().toLocaleTimeString() }]);
  };

  return (
    <div className="flex flex-col w-3/4 p-4">
      <h2 className="text-2xl font-bold mb-4">Room: {activeRoom}</h2>
      <div className="flex-1 overflow-y-auto bg-gray-900 rounded-lg p-4 shadow-inner">
        {messages.map((m, i) => (
          <div key={i} className="mb-2">
            <span className="font-semibold text-blue-400">{m.sender}</span>: {m.text}
            <span className="text-xs text-gray-500 ml-2">{m.time}</span>
          </div>
        ))}
      </div>
      <MessageInput onSend={handleSend} />
    </div>
  );
}
