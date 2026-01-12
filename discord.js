const { Client, GatewayIntentBits } = require("discord.js");

const client = new Client({
  intents: [GatewayIntentBits.DirectMessages],
});

client.login(process.env.DISCORD_TOKEN);

async function sendDM(userId, message) {
  const user = await client.users.fetch(userId);
  if (!user) throw new Error("Discord user not found");
  await user.send(message);
}

module.exports = { sendDM };
