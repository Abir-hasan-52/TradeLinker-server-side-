const express = require("express");
const cors = require("cors");
const app = express();
const post = process.env.PORT || 3000;
const { MongoClient, ServerApiVersion, ObjectId } = require("mongodb");
require("dotenv").config();

//   Middleware
app.use(cors());
app.use(express.json());

const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASSWORD}@cluster0.kxazpdy.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0`;

// Create a MongoClient with a MongoClientOptions object to set the Stable API version
const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  },
});
// Firebase Admin SDK setup
// const admin = require('firebase-admin');
// const decoded= Buffer.from(process.env.FB_SERVICE_KEY,'base64').toString('utf-8');
// const serviceAccount = JSON.parse(decoded);

// admin.initializeApp({
//   credential: admin.credential.cert(serviceAccount),
// });
// sdk
const admin = require("firebase-admin");

const decoded = Buffer.from(process.env.FB_SERVICE, "base64").toString("utf-8");
const serviceAccount = JSON.parse(decoded);

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
});

const verifyFirebaseToken = async (req, res, next) => {
  const authHeader = req.headers?.authorization;
  console.log("authHeader:", authHeader);
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).send({ error: "Unauthorized access" });
  }
  const token = authHeader.split(" ")[1];
  try {
    const decoded = await admin.auth().verifyIdToken(token);
    console.log("Decoded token:", decoded);
    req.user = decoded;

    next();
  } catch (error) {
    console.error("Error verifying token:", error);
    return res.status(401).send({ error: "Unauthorized access" });
  }
};

//
// const verifyTokenEmail = (req, res, next) => {
//   const tokenEmail = req.user?.email;
//   const requestedEmail =
//     req.query.userEmail || req.query.email || req.body.userEmail;

//   if (!tokenEmail || tokenEmail !== requestedEmail) {
//     return res.status(403).send({ error: "Forbidden access: email mismatch" });
//   }

//   next();
// };

async function run() {
  try {
    // Connect the client to the server	(optional starting in v4.7)
    // await client.connect();
    const productsCollection = client
      .db("tradeLinkerDB")
      .collection("tradeProducts");

    const cartCollection = client.db("tradeLinkerDB").collection("cart");

    // Products API
    app.get("/all-products", async (req, res) => {
      const cursor = productsCollection.find();
      const result = await cursor.toArray();
      res.send(result);
    });
    

    app.get("/products", async (req, res) => {
      try {
        const { search, minPrice, maxPrice } = req.query;

        // Build MongoDB query
        let query = {};

        // Search by product name or brand
        if (search) {
          query.$or = [
            { name: { $regex: search, $options: "i" } },
            { brand: { $regex: search, $options: "i" } },
          ];
        }

        // Filter by price range
        if (minPrice || maxPrice) {
          query.price = {};
          if (minPrice) query.price.$gte = parseFloat(minPrice);
          if (maxPrice) query.price.$lte = parseFloat(maxPrice);
        }

        const products = await productsCollection.find(query).toArray();

        res.status(200).send(products);
      } catch (error) {
        console.error("Failed to fetch products:", error);
        res.status(500).send({ error: "Internal Server Error" });
      }
    });

    // GET /new-arrivals
    app.get("/new-arrivals", async (req, res) => {
      try {
        const products = await productsCollection
          .find()
          .sort({ createdAt: -1 }) // newest first
          .limit(8)
          .toArray();
        res.json(products);
      } catch (error) {
        console.error(error);
        res.status(500).json({ message: "Failed to fetch new arrivals" });
      }
    });

    // GET a single product by ID
    app.get("/products/:id", async (req, res) => {
      try {
        const id = req.params.id;
        if (!ObjectId.isValid(id)) {
          return res.status(400).json({ message: "Invalid product ID" });
        }

        const product = await productsCollection.findOne({
          _id: new ObjectId(id),
        });

        if (!product) {
          return res.status(404).json({ message: "Product not found" });
        }

        res.status(200).json(product);
      } catch (error) {
        console.error("Error fetching product:", error);
        res.status(500).json({ message: "Server error", error: error.message });
      }
    });
    // Update discount price for a product
    app.patch("/products/:id/discount", async (req, res) => {
      const id = req.params.id;
      const { discountPrice } = req.body;

      if (!discountPrice || discountPrice <= 0) {
        return res.status(400).send({ error: "Invalid discount price" });
      }

      try {
        const result = await productsCollection.updateOne(
          { _id: new ObjectId(id) },
          { $set: { discountPrice: discountPrice } }
        );

        if (result.modifiedCount === 0) {
          return res
            .status(404)
            .send({ error: "Product not found or no change" });
        }

        res.send({ message: "Discount updated successfully" });
      } catch (error) {
        console.error("Error updating discount:", error);
        res.status(500).send({ error: "Internal Server Error" });
      }
    });
    // Get discounted products
    app.get("/discounted", async (req, res) => {
      try {
        const discountedProducts = await productsCollection
          .aggregate([
            {
              $match: {
                discountPrice: { $exists: true, $ne: null },
              },
            },
            {
              $addFields: {
                isDiscountValid: { $lt: ["$discountPrice", "$price"] },
              },
            },
            {
              $match: {
                isDiscountValid: true,
              },
            },
            { $limit: 8 },
          ])
          .toArray();

        res.status(200).send(discountedProducts);
      } catch (error) {
        console.error("Error fetching discounted products:", error);
        res.status(500).send({ error: "Internal Server Error" });
      }
    });

    // Add a new product
    app.post("/add-product", async (req, res) => {
      const product = req.body;
      const result = await productsCollection.insertOne(product);
      res.send(result);
    });
    //  app.get("/all-products/:id", async (req, res) => {
    //     const id = req.params.id;
    //     const query = { _id: new ObjectId(id) };
    //     const product = await productsCollection.findOne(query);
    //     res.send(product);
    // });
    app.get("/all-products/:id", async (req, res) => {
      const id = req.params.id;

      // try both ObjectId and string
      let product = null;
      try {
        product = await productsCollection.findOne({ _id: new ObjectId(id) });
      } catch (err) {
        product = await productsCollection.findOne({ _id: id });
      }

      if (!product) {
        return res.status(404).send({ message: "Product not found" });
      }

      res.send(product);
    });
    // Decrease product quantity
    app.patch("/decrease-quantity/:id", async (req, res) => {
      const id = req.params.id;
      const { quantityToBuy } = req.body;

      try {
        const product = await productsCollection.findOne({
          _id: new ObjectId(id),
        });

        if (!product || product.main_quantity < quantityToBuy) {
          return res.status(400).send({
            error: "Not enough quantity available",
          });
        }

        const result = await productsCollection.updateOne(
          { _id: new ObjectId(id) },
          { $inc: { main_quantity: -quantityToBuy } }
        );

        res.send(result);
      } catch (error) {
        res.status(500).send({ error: error.message });
      }
    });

    // Update a product
    app.put("/update-product/:id", async (req, res) => {
      const id = req.params.id;
      const updatedProduct = req.body;
      const query = { _id: new ObjectId(id) };
      const options = { upsert: true };
      const updateDoc = {
        $set: updatedProduct,
      };
      const result = await productsCollection.updateOne(
        query,
        updateDoc,
        options
      );
      res.send(result);
    });
    // find products by category
    app.get("/category-products", async (req, res) => {
      const category = req.query.category;
      const query = {};
      if (category)
        query.category = { $regex: new RegExp(category.trim(), "i") };
      // if (category) {
      //   query.category = { $regex: new RegExp(category.trim(), "i") }; // case-insensitive
      // }
      const cursor = productsCollection.find(query);
      const result = await cursor.toArray();
      res.send(result);
    });

    // get products created by a specific user
    app.get(
      "/my-products",
      verifyFirebaseToken, // Ensure the user is authenticated

      async (req, res) => {
        const createdBy = req.query.createdBy;
        if (createdBy !== req.user.email) {
          return res.status(403).send({ error: "Forbidden access" });
        }

        console.log("req headers:", req.headers);
        const query = {};
        if (createdBy) query.createdBy = createdBy;
        //   if (category) query.category = { $regex: new RegExp(category.trim(), "i") }; // case-insensitive
        const cursor = productsCollection.find(query);
        const result = await cursor.toArray();
        res.send(result);
      }
    );

    // cart API
    // Save bought product to cart
    app.post("/cart", async (req, res) => {
      const cartItem = req.body; // should include userEmail, productId, quantity, etc.
      const result = await cartCollection.insertOne(cartItem);
      res.send(result);
    });

    // Get cart items for a specific user
    //  /cart?userEmail=someone@gmail.com
    app.get("/cart", async (req, res) => {
      const userEmail = req.query.userEmail;
      console.log("userEmail from query:", userEmail);
      if (!userEmail) {
        return res
          .status(400)
          .send({ error: "userEmail query parameter is required" });
      }
      const query = { userEmail };
      const result = await cartCollection.find(query).toArray();
      res.send(result);
    });

    // Delete a cart item
    app.delete("/cart/:id", async (req, res) => {
      const id = req.params.id;
      const query = { _id: new ObjectId(id) };
      const result = await cartCollection.deleteOne(query);
      res.send(result);
    });
    // increment product quantity in cart

    app.patch("/increase-quantity/:id", async (req, res) => {
      const id = req.params.id;
      const { quantity } = req.body;

      console.log("PATCH /increase-quantity called with:", id, quantity);

      if (!quantity || typeof quantity !== "number") {
        return res.status(400).send({ error: "Invalid quantity" });
      }

      try {
        const result = await productsCollection.updateOne(
          { _id: new ObjectId(id) },
          { $inc: { main_quantity: quantity } }
        );

        console.log("Update result:", result);
        res.send(result);
      } catch (error) {
        console.error("Error in increase-quantity:", error);
        res.status(500).send({ error: error.message });
      }
    });

    // Send a ping to confirm a successful connection
    // await client.db("admin").command({ ping: 1 });
    // console.log(
    //   "Pinged your deployment. You successfully connected to MongoDB!"
    // );
  } finally {
    // Ensures that the client will close when you finish/error
    // await client.close();
  }
}
run().catch(console.dir);

app.get("/", (req, res) => {
  res.send("Welcome to the TradeLinker server side!");
});

app.listen(post, () => {
  console.log(`Server is running on port ${post}`);
});
