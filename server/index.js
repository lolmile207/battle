import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';

const app = express();
app.use(express.static('public'));

const httpServer = createServer(app);
const io = new Server(httpServer);

io.on('connection', (socket) => {
    console.log("un joueur s'est connecté, son ID est ${socket.id}");

    socket.on('dire_bonjour', (texte) => {
        console.log("le joueur ${socket.id} a dit ${texte}");

        socket.emit('reponse_serveur', "OK");
    });

    socket.on('disconect', () => {
        console.log("le joueur ${socket.id} s'est déconnecté");
    });
});


const PORT = process.env.PORT || 3000;

httpServer.listen(PORT, () => {
    console.log("server démarré sur http://localhost:${PORT}");
});