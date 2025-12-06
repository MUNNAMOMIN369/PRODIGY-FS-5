import React, { useState } from "react";
import Sidebar from "./Sidebar";
import ChatWindow from "./ChatWindow";

export default function ChatRoom({ user }) {
  const [activeRoom, setActiveRoom] = useState("General");

  return (
    <div className="flex h-full">
      <Sidebar user={user} setActiveRoom={setActiveRoom} />
      <ChatWindow user={user} activeRoom={activeRoom} />
    </div>
  );
}
