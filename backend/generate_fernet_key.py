#!/usr/bin/env python3
"""
Generate a Fernet encryption key for storing OAuth tokens securely.
Run this script to generate a FERNET_KEY for your .env file.
"""

from cryptography.fernet import Fernet

if __name__ == "__main__":
    key = Fernet.generate_key()
    print("\n" + "="*60)
    print("Generated FERNET_KEY:")
    print("="*60)
    print(key.decode())
    print("="*60)
    print("\nAdd this to your .env file:")
    print(f"FERNET_KEY={key.decode()}")
    print("\n⚠️  IMPORTANT: Keep this key secret and never commit it to git!")
    print("="*60 + "\n")

