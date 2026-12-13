const socket = io();

const bouton = document.getElementById('btn-test');
const texteStatus = document.getElementById('status');

bouton.addEventListener('click', () => {
    socket.emit('dire_bonjour', "bonjour depuis mon navigateur");
});

socket.on('reponse_serveur', (message) => {
    texteStatus.texteContent = message;
});