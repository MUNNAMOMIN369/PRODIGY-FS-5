import React, { useState } from "react";

export default function Login({ setUser }) {
  const [username, setUsername] = useState("");

  const handleLogin = () => {
    if (username.trim()) setUser(username);
  };

  return (
    <div className="flex flex-col items-center justify-center h-full">
      <h1 className="text-4xl font-bold mb-6">Welcome to ChatApp 💬</h1>
      <input
        type="text"
        placeholder="Enter your username"
        value={username}
        onChange={(e) => setUsername(e.target.value)}
        className="px-4 py-2 rounded-lg bg-gray-700 text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
      />
      <button
        onClick={handleLogin}
        className="mt-4 px-6 py-2 bg-blue-600 hover:bg-blue-700 rounded-lg shadow-lg"
      >
        Join Chat
      </button>
    </div>
  );
}
