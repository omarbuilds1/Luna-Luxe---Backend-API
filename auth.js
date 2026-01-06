module.exports = (req, res, next) => {
  console.log("HEADERS:", req.headers);
  console.log("API_SECRET ENV:", process.env.API_SECRET);

  const authHeader = req.headers.authorization;
  const apiKeyHeader = req.headers["x-api-key"];

  let token = null;

  if (authHeader && authHeader.startsWith("Bearer ")) {
    token = authHeader.split(" ")[1];
  } else if (apiKeyHeader) {
    token = apiKeyHeader;
  }

  console.log("TOKEN RECEIVED:", token);

  if (!token || token !== process.env.API_SECRET) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  next();
};
