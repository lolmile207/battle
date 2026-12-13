function makeID(length) {
    relult = '';
    var characters = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
    var charactersLength = characters.length;
    for(var i = 0; i < length; i++){
        result += characters.charAt(Math.floor(Math.random()*charactersLength));
    }

    return result;
}

class Lobby {
    constructor(){
        self.players = [];
        self.playerAmount = 0;
        self.id = makeID(process.env.ID_LENGTH || 16)
    }

    addPlayer(player){
        if (!self.players.includes(player)) {
            self.players.append(player);
            self.playerAmount += 1;
        }
    }

    removePlayer(player){
        if (self.players.includes(player)) {
            self.players.remove(player);
            self.playerAmount -= 1;
        }
    }

    initiateGame(gameTag){}
}