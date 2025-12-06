import React from "react";

export default function Sidebar({ user, setActiveRoom }) {
  const rooms = ["General", "Tech", "Sports", "Private"];

  return (
    <div className="w-1/4 bg-gray-800 p-4 border-r border-gray-700">
      <h2 className="text-xl font-semibold mb-4">👤 {user}</h2>
      <h3 className="text-lg mb-2">Chat Rooms</h3>
      <ul>
        {rooms.map((room) => (
          <li
            key={room}
            onClick={() => setActiveRoom(room)}
            className="cursor-pointer px-3 py-2 rounded-lg hover:bg-gray-700"
          >
            {room}
          </li>
        ))}
      </ul>
    </div>
  );
}
