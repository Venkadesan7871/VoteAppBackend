require("dotenv").config();
const express = require("express");
const cors = require("cors");
const mongoose = require("mongoose");

const app = express();
const PORT = process.env.PORT || 5001;

// ======================
// MIDDLEWARE
// ======================
app.use(cors({
  origin: process.env.FRONTEND_URL || "http://localhost:5173",
  credentials: true
}));
app.use(express.json());

// ======================
// MONGODB CONNECTION
// ======================
mongoose.connect(process.env.MONGO_URI, {
  useNewUrlParser: true,
  useUnifiedTopology: true,
  dbName: process.env.DB_NAME
})
.then(() => console.log("✅ Connected to MongoDB Atlas"))
.catch(err => console.error("❌ MongoDB connection error:", err));

// ======================
// SCHEMAS & MODELS
// ======================
const userSchema = new mongoose.Schema({
  username: String,
  password: String
});
const User = mongoose.model("userdetails", userSchema);

const voteSchema = new mongoose.Schema({
  username: String,
  title: String,
  status: String,
  security: String,
  password: String
});
const Vote = mongoose.model("votes", voteSchema);

const voteOptionSchema = new mongoose.Schema({
  vote_title: String,
  name: String,
  votes: Number
});
const VoteOption = mongoose.model("vote_options", voteOptionSchema);

// ======================
// ROUTES
// ======================

// Register
app.post("/register", async (req, res) => {
  const { username, password } = req.body;
  try {
    const existingUser = await User.findOne({ username });
    if (existingUser) return res.status(400).json({ message: "Username already exists!" });

    const newUser = new User({ username, password });
    await newUser.save();
    res.json({ message: "User registered successfully!" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Login
app.post("/login", async (req, res) => {
  const { username, password } = req.body;
  try {
    const user = await User.findOne({ username, password });
    if (user) res.json({ message: "Login successful!", user });
    else res.status(401).json({ message: "Invalid username or password!" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Check table (duplicate title)
app.post("/check-table", async (req, res) => {
  const { name } = req.body;
  try {
    const vote = await Vote.findOne({ title: name });
    if (vote) res.json({ exists: true, message: "Table name already exists" });
    else res.json({ exists: false, message: "Table name is available" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Create vote
app.post("/create-vote", async (req, res) => {
  const { name, username, status, visibility, password, options } = req.body;
  try {
    const exists = await Vote.findOne({ title: name });
    if (exists) return res.status(400).json({ error: "Table name already exists" });

    const newVote = new Vote({
      username,
      title: name,
      status,
      security: visibility,
      password
    });
    await newVote.save();

    const optionDocs = options.map(opt => ({
      vote_title: name,
      name: opt.text,
      votes: opt.count
    }));
    await VoteOption.insertMany(optionDocs);

    res.json({ message: "Vote table created successfully" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// All votes
app.post("/all-votes", async (req, res) => {
  try {
    const votes = await Vote.find();
    const options = await VoteOption.find();

    const grouped = {};
    votes.forEach(v => {
      const related = options.filter(o => o.vote_title === v.title);
      const totalVotes = related.reduce((sum, o) => sum + o.votes, 0);
      grouped[v.title] = {
        name: v.title,
        totalVotes,
        optionCount: related.length,
        username: v.username,
        visibility: v.security,
        status: v.status
      };
    });

    res.json(Object.values(grouped));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// My votes (user specific)
app.post("/my-votes", async (req, res) => {
  const { username } = req.body;
  try {
    const votes = await Vote.find({ username });
    const options = await VoteOption.find();

    const grouped = votes.map(v => {
      const related = options.filter(o => o.vote_title === v.title);
      const totalVotes = related.reduce((sum, o) => sum + o.votes, 0);
      return {
        name: v.title,
        totalVotes,
        username: v.username,
        visibility: v.security,
        status: v.status
      };
    });

    res.json(grouped);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// View votes (individual table details)
app.post("/view-votes", async (req, res) => {
  const { username, tableName, isEdit } = req.body;
  try {
    const vote = await Vote.findOne({ username, title: tableName });
    if (!vote) return res.status(404).json({ message: "Vote not found" });

    const options = await VoteOption.find({ vote_title: tableName });
    const formatted = options.map(o => ({
      text: o.name,
      count: o.votes
    }));
    
    res.json({
      table: tableName,
      username,
      options: formatted,
      password : isEdit ? vote.password : null
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete vote
app.post("/delete-vote", async (req, res) => {
  const { name, username } = req.body;
  try {
    const vote = await Vote.findOne({ title: name, username });
    if (!vote) return res.status(404).json({ error: "Vote not found" });

    await VoteOption.deleteMany({ vote_title: name });
    await Vote.deleteOne({ title: name, username });

    res.json({ message: "Vote table and options deleted successfully" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Update table
app.post("/updateTable", async (req, res) => {
  const {
    currentTabeleName,
    updatedTabelName,
    userName,
    updateVotes,
    security,
    password,
    status
  } = req.body;

  try {
    // update main vote table
    await Vote.updateOne(
      { title: currentTabeleName, username: userName },
      { $set: { title: updatedTabelName, status, security, password } }
    );

    // update all options
    for (const v of updateVotes) {
      await VoteOption.updateOne(
        { vote_title: currentTabeleName, name: v.text },
        { $set: { vote_title: updatedTabelName, votes: v.count } }
      );
    }

    res.json({ message: "Table updated successfully" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Check password
app.post("/check-pass", async (req, res) => {
  const { username, tableName, password } = req.body;
  try {
    const vote = await Vote.findOne({ username, title: tableName });
    if (!vote) return res.status(404).json({ message: "Vote table not found" });

    const isPasswordMatch = vote.password === password;
    res.json({ success: true, isPasswordMatch });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
// ======================
// SERVER START
// ======================
app.listen(PORT, () => {
  console.log(`🚀 Server running on http://localhost:${PORT}`);
});
