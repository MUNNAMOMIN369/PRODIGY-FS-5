import React, { useState } from "react";
import Login from "./components/Login";
import ChatRoom from "./components/ChatRoom";

function App() {
  const [user, setUser] = useState(null);

  return (
    <div className="h-screen w-screen bg-gradient-to-br from-gray-900 via-gray-800 to-black text-white">
      {!user ? (
        <Login setUser={setUser} />
      ) : (
        <ChatRoom user={user} />
      )}
    </div>
  );
}

export default App;
