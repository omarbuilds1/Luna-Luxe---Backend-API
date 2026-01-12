const axios = require("axios");

const ROBLOX_API = "https://apis.roblox.com";
const USERS_API = "https://users.roblox.com";
const INVENTORY_API = "https://inventory.roblox.com";

async function userExists(userId) {
  try {
    const res = await axios.get(`${USERS_API}/v1/users/${userId}`);
    return !!res.data?.id;
  } catch {
    return false;
  }
}

async function gamepassExists(gamepassId) {
  try {
    const res = await axios.get(
      `${ROBLOX_API}/marketplace/products/${gamepassId}`
    );
    return res.data?.ProductType === "GamePass";
  } catch {
    return false;
  }
}

async function userOwnsGamepass(userId, gamepassId) {
  try {
    const res = await axios.get(
      `${INVENTORY_API}/v1/users/${userId}/items/GamePass/${gamepassId}`
    );
    return res.data?.data?.length > 0;
  } catch {
    return false;
  }
}

module.exports = {
  userExists,
  gamepassExists,
  userOwnsGamepass,
};
